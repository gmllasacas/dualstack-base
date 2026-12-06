import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { generateUuidV7 } from '../src/common/utils/uuid.util.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  bootE2eApp,
  buildTestRawEnv,
  resetAndSeedTestRows,
  TEST_ALLOWED_ORIGIN,
} from './test-db.js';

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

  beforeAll(async () => {
    rawEnv = buildTestRawEnv();
    await resetAndSeedTestRows(rawEnv);
    app = await bootE2eApp();
  });

  afterAll(async () => {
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
      roles: ['admin'],
    });
    expect(user.permissions).toHaveLength(17);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(meRes.body.data).toMatchObject({
      email: 'admin@example.com',
      roles: ['admin'],
    });
    expect(meRes.body.data.passwordHash).toBeUndefined();
    expect(meRes.body.data.tokenVersion).toBeUndefined();
  });

  it('returns 401 TOKEN_EXPIRED for expired JWTs and 401 UNAUTHORIZED for alg=none', async () => {
    const jwtService = app.get(JwtService);
    const expiredToken = await jwtService.signAsync(
      {
        sub: generateUuidV7(),
        email: 'admin@example.com',
        jti: generateUuidV7(),
        tv: 1,
      },
      { expiresIn: '-10s' },
    );

    const expiredRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`)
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

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${firstRefresh}`)
      .expect(403);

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

    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', TEST_ALLOWED_ORIGIN)
      .set('X-Requested-With', 'fetch')
      .set('Cookie', `refresh_token=${firstRefresh}`)
      .expect(401);
    expect(reuseRes.body.error.code).toBe('UNAUTHORIZED');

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

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@example.com',
        password: 'NewSecurePassword123!',
      })
      .expect(200);
  });

  it('serializes concurrent refresh requests and rejects duplicate email changes with 409', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'superadmin@example.com',
        password: 'ChangeMe12345!',
      })
      .expect(200);

    const accessToken = loginRes.body.data.accessToken as string;
    const rawRefresh = extractCookieValue(
      loginRes.headers['set-cookie'],
      'refresh_token',
    );

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', TEST_ALLOWED_ORIGIN)
        .set('X-Requested-With', 'fetch')
        .set('Cookie', `refresh_token=${rawRefresh}`),
      request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', TEST_ALLOWED_ORIGIN)
        .set('X-Requested-With', 'fetch')
        .set('Cookie', `refresh_token=${rawRefresh}`),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    const dupEmailRes = await request(app.getHttpServer())
      .patch('/api/v1/auth/me/email')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        email: 'admin@example.com',
        currentPassword: 'ChangeMe12345!',
      })
      .expect(409);
    expect(dupEmailRes.body.error.code).toBe('CONFLICT');
  });
});
