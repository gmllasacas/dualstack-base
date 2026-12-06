import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  bootE2eApp,
  buildTestRawEnv,
  resetAndSeedTestRows,
} from './test-db.js';

// Minimal 1x1 PNG buffer for branding asset upload verification.
const MINIMAL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('Configuration Module (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const rawEnv = buildTestRawEnv();
    await resetAndSeedTestRows(rawEnv);
    app = await bootE2eApp();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('serves public config, validates updates, audits changes, and uploads branding assets', async () => {
    const publicRes = await request(app.getHttpServer())
      .get('/api/v1/configuration/public')
      .expect(200);
    expect(publicRes.body.data).toMatchObject({
      siteTitle: 'Project Base',
      generalTimezone: 'UTC',
    });

    await request(app.getHttpServer()).get('/api/v1/configuration').expect(401);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: 'ChangeMe12345!' })
      .expect(200);
    const token = loginRes.body.data.accessToken as string;

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/configuration?group=branding')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (listRes.body.data as Array<{ key: string }>).some(
        (entry) => entry.key === 'site.title',
      ),
    ).toBe(true);

    const unknownRes = await request(app.getHttpServer())
      .put('/api/v1/configuration')
      .set('Authorization', `Bearer ${token}`)
      .send({ entries: [{ key: 'unknown.key', value: 'x' }] })
      .expect(422);
    expect(unknownRes.body.error.code).toBe('VALIDATION_ERROR');

    const unsafeUrlRes = await request(app.getHttpServer())
      .put('/api/v1/configuration')
      .set('Authorization', `Bearer ${token}`)
      .send({ entries: [{ key: 'site.logo', value: 'javascript:alert(1)' }] })
      .expect(422);
    expect(unsafeUrlRes.body.error.code).toBe('VALIDATION_ERROR');

    for (const invalidUrl of [
      'https://external.example/logo.png',
      'http://external.example/logo.png',
      '//external.example/logo.png',
      '/configuration/../secret.png',
    ]) {
      const externalUrlRes = await request(app.getHttpServer())
        .put('/api/v1/configuration')
        .set('Authorization', `Bearer ${token}`)
        .send({ entries: [{ key: 'site.logo', value: invalidUrl }] })
        .expect(422);
      expect(externalUrlRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    await request(app.getHttpServer())
      .put('/api/v1/configuration')
      .set('Authorization', `Bearer ${token}`)
      .send({ entries: [{ key: 'site.icon', value: '/favicon.ico' }] })
      .expect(200);

    await request(app.getHttpServer())
      .put('/api/v1/configuration')
      .set('Authorization', `Bearer ${token}`)
      .send({ entries: [{ key: 'site.title', value: 'Acme Portal' }] })
      .expect(200);

    const updatedPublic = await request(app.getHttpServer())
      .get('/api/v1/configuration/public')
      .expect(200);
    expect(updatedPublic.body.data.siteTitle).toBe('Acme Portal');

    const auditRes = await request(app.getHttpServer())
      .get('/api/v1/audit-logs?action=CONFIGURATION_UPDATED')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .post('/api/v1/configuration/logo')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', MINIMAL_PNG, {
        filename: 'logo.png',
        contentType: 'image/png',
      })
      .expect(200);

    const afterUploadPublic = await request(app.getHttpServer())
      .get('/api/v1/configuration/public')
      .expect(200);
    const logoPath = afterUploadPublic.body.data.siteLogo as string;
    expect(logoPath).toMatch(/^\/configuration\/assets\//);

    const assetRes = await request(app.getHttpServer())
      .get(`/api/v1${logoPath}`)
      .expect(200);
    expect(assetRes.headers['x-content-type-options']).toBe('nosniff');
    expect(assetRes.headers['cross-origin-resource-policy']).toBe('cross-origin');

    await fs.rm(
      path.resolve(process.cwd(), 'storage', 'branding', path.basename(logoPath)),
      { force: true },
    );

    // Verify DB-backed security.password_min_length and security.login_rate_limit enforcement.
    await request(app.getHttpServer())
      .put('/api/v1/configuration')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entries: [
          { key: 'security.password_min_length', value: '14' },
          { key: 'security.login_rate_limit', value: '3' },
        ],
      })
      .expect(200);

    const shortUserRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({
        email: 'short-policy@example.com',
        password: 'TwelveChar1!',
        firstName: 'Short',
        lastName: 'Policy',
      })
      .expect(422);
    expect(shortUserRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(shortUserRes.body.error.details[0].message).toContain('14');

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({
        email: 'strong-policy@example.com',
        password: 'FourteenChars!',
        firstName: 'Strong',
        lastName: 'Policy',
      })
      .expect(201);

    const shortPwChange = await request(app.getHttpServer())
      .patch('/api/v1/auth/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        currentPassword: 'ChangeMe12345!',
        newPassword: 'TwelveChar1!',
      })
      .expect(422);
    expect(shortPwChange.body.error.code).toBe('VALIDATION_ERROR');

    // Initial admin login above counts as attempt #1; 2 more reach limit=3, 4th triggers 429.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'missing@example.com', password: 'WrongPassword1!' })
        .expect(401);
    }

    const throttledRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'missing@example.com', password: 'WrongPassword1!' })
      .expect(429);
    expect(throttledRes.body.error.code).toBe('RATE_LIMITED');
  });
});
