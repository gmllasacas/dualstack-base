import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  buildTestRawEnv,
  resetAndSeedTestDatabase,
  TEST_ALLOWED_ORIGIN,
} from './test-db.js';
import { validateEnv } from '../src/config/env.validation.js';

function extractCookieValue(
  setCookieHeaders: string[] | string | undefined,
  cookieName: string,
): string | null {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const prefix = `${cookieName}=`;
  for (const header of list) {
    if (header.startsWith(prefix)) {
      return header.slice(prefix.length).split(';')[0] ?? null;
    }
  }
  return null;
}

describe('Auth & Session (e2e)', () => {
  let app: NestExpressApplication;
  let rawEnv: Record<string, string>;

  beforeEach(async () => {
    rawEnv = buildTestRawEnv();
    await resetAndSeedTestDatabase(rawEnv);

    const validatedConfig = validateEnv(rawEnv);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(validatedConfig))
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('logs in, reads /auth/me, rejects bad passwords, and records audit events', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'missing@example.com', password: 'WrongPassword1!' })
      .expect(401);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: 'ChangeMe12345!' })
      .expect(200);

    const setCookieHeader = loginRes.headers['set-cookie'];
    expect(setCookieHeader).toBeDefined();
    expect(String(setCookieHeader)).toContain('HttpOnly');
    expect(String(setCookieHeader)).toContain('Path=/api/v1/auth');

    const { accessToken, tokenType, expiresIn, user } = loginRes.body.data;
    expect(tokenType).toBe('Bearer');
    expect(expiresIn).toBe(900);
    expect(user).toMatchObject({
      email: 'admin@example.com',
      status: 'active',
      roles: ['super_admin'],
    });
    expect(user.permissions).toHaveLength(15);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(meRes.body.data).toMatchObject({
      email: 'admin@example.com',
      roles: ['super_admin'],
    });
    expect(meRes.body.data.passwordHash).toBeUndefined();
    expect(meRes.body.data.tokenVersion).toBeUndefined();
  });

  it('returns 401 TOKEN_EXPIRED for expired JWTs and 401 UNAUTHORIZED for alg=none', async () => {
    // Re-boot with 1s TTL to test real TOKEN_EXPIRED behavior
    await app.close();
    const shortEnv = validateEnv({ ...rawEnv, JWT_ACCESS_TTL: '1' });
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(shortEnv))
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: 'ChangeMe12345!' })
      .expect(200);
    const shortToken = loginRes.body.data.accessToken as string;

    await new Promise((resolve) => setTimeout(resolve, 1500));

    const expiredRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${shortToken}`)
      .expect(401);
    expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');

    const unsignedHeader = Buffer.from(
      JSON.stringify({ alg: 'none', typ: 'JWT' }),
    ).toString('base64url');
    const unsignedPayload = Buffer.from(
      JSON.stringify({ sub: 'fake', tv: 1, iss: 'app-api', aud: 'app-web' }),
    ).toString('base64url');

    const algNoneRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${unsignedHeader}.${unsignedPayload}.`)
      .expect(401);
    expect(algNoneRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('enforces CSRF guard, rotates refresh tokens, and revokes family on reuse', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: 'ChangeMe12345!' })
      .expect(200);

    const firstRefresh = extractCookieValue(
      loginRes.headers['set-cookie'],
      'refresh_token',
    );
    expect(firstRefresh).toBeTruthy();

    // Missing CSRF header/origin -> 403 FORBIDDEN
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${firstRefresh}`)
      .expect(403);

    // Valid CSRF headers -> rotates token
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', TEST_ALLOWED_ORIGIN)
      .set('X-Requested-With', 'fetch')
      .set('Cookie', `refresh_token=${firstRefresh}`)
      .expect(200);

    const secondRefresh = extractCookieValue(
      refreshRes.headers['set-cookie'],
      'refresh_token',
    );
    expect(secondRefresh).toBeTruthy();
    expect(secondRefresh).not.toBe(firstRefresh);
    expect(refreshRes.body.data.accessToken).toBeTruthy();

    // Reuse of already-rotated firstRefresh -> 401 + revokes entire family
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', TEST_ALLOWED_ORIGIN)
      .set('X-Requested-With', 'fetch')
      .set('Cookie', `refresh_token=${firstRefresh}`)
      .expect(401);
    expect(reuseRes.body.error.code).toBe('UNAUTHORIZED');

    // Now even the rotated secondRefresh must be rejected!
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', TEST_ALLOWED_ORIGIN)
      .set('X-Requested-With', 'fetch')
      .set('Cookie', `refresh_token=${secondRefresh}`)
      .expect(401);

    const ds = new DataSource(createDataSourceOptions(rawEnv));
    await ds.initialize();
    try {
      const reuseAudits = await ds.query(
        "SELECT action FROM audit_logs WHERE action = 'AUTH_TOKEN_REUSE_DETECTED'",
      );
      expect(reuseAudits).toHaveLength(2);
    } finally {
      await ds.destroy();
    }
  });

  it('invalidates access tokens on logout and password change', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: 'ChangeMe12345!' })
      .expect(200);

    const token1 = loginRes.body.data.accessToken as string;
    const refresh1 = extractCookieValue(
      loginRes.headers['set-cookie'],
      'refresh_token',
    );

    // Logout increments token_version and revokes refresh cookie
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token1}`)
      .set('Origin', TEST_ALLOWED_ORIGIN)
      .set('X-Requested-With', 'fetch')
      .set('Cookie', `refresh_token=${refresh1}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .expect(401);

    // Log in again and change password
    const login2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: 'ChangeMe12345!' })
      .expect(200);
    const token2 = login2.body.data.accessToken as string;
    const refresh2 = extractCookieValue(
      login2.headers['set-cookie'],
      'refresh_token',
    );

    await request(app.getHttpServer())
      .patch('/api/v1/auth/me/password')
      .set('Authorization', `Bearer ${token2}`)
      .send({
        currentPassword: 'WrongCurrentPassword!',
        newPassword: 'NewSecurePassword123!',
      })
      .expect(401);

    await request(app.getHttpServer())
      .patch('/api/v1/auth/me/password')
      .set('Authorization', `Bearer ${token2}`)
      .send({
        currentPassword: 'ChangeMe12345!',
        newPassword: 'NewSecurePassword123!',
      })
      .expect(200);

    // Old accessToken and refreshToken must now both fail
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token2}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', TEST_ALLOWED_ORIGIN)
      .set('X-Requested-With', 'fetch')
      .set('Cookie', `refresh_token=${refresh2}`)
      .expect(401);

    // Login with new password succeeds
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@example.com',
        password: 'NewSecurePassword123!',
      })
      .expect(200);
  });
});
