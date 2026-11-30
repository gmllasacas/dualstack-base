import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { generateUuidV7, isValidUuid } from '../src/common/utils/uuid.util.js';
import {
  bootE2eApp,
  resetAndSeedTestRows,
  TEST_ALLOWED_ORIGIN,
  TEST_BLOCKED_ORIGIN,
} from './test-db.js';

async function loginAsSeedAdmin(
  instance: NestExpressApplication,
): Promise<string> {
  const loginRes = await request(instance.getHttpServer())
    .post('/api/v1/auth/login')
    .send({
      email: 'admin@example.com',
      password: 'ChangeMe12345!',
    })
    .expect(200);
  return loginRes.body.data.accessToken as string;
}

describe('Core Infrastructure (e2e)', () => {
  beforeAll(async () => {
    await resetAndSeedTestRows();
  });

  // Only one Nest app may be active at a time because @nestjs/passport registers
  // JwtStrategy on a process-global passport instance.
  describe('default config', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await bootE2eApp();
    });

    afterAll(async () => {
      if (app) {
        await app.close();
      }
    });

    it('GET /api/v1/health returns detailed status when HEALTH_DETAILS=true', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health')
        .expect(200);

      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['x-request-id']).toBeDefined();
      expect(isValidUuid(res.headers['x-request-id'])).toBe(true);
      expect(res.body).toMatchObject({
        data: {
          status: 'ok',
          backend: 'nest',
          database: 'up',
        },
        meta: {
          requestId: res.headers['x-request-id'],
        },
      });
      expect(typeof res.body.data.timestamp).toBe('string');
    });

    it('validates X-Request-Id and regenerates invalid values', async () => {
      const validId = generateUuidV7();

      const echoed = await request(app.getHttpServer())
        .get('/api/v1/health')
        .set('X-Request-Id', validId)
        .expect(200);
      expect(echoed.headers['x-request-id']).toBe(validId);
      expect(echoed.body.meta.requestId).toBe(validId);

      const regenerated = await request(app.getHttpServer())
        .get('/api/v1/health')
        .set('X-Request-Id', 'not-a-uuid')
        .expect(200);
      expect(regenerated.headers['x-request-id']).not.toBe('not-a-uuid');
      expect(isValidUuid(regenerated.headers['x-request-id'])).toBe(true);
    });

    it('returns 422 VALIDATION_ERROR and 404 NOT_FOUND in CONTRACT.md envelope', async () => {
      const token = await loginAsSeedAdmin(app);

      const validationRes = await request(app.getHttpServer())
        .get('/api/v1/statuses?entityType=invalid_type')
        .set('Authorization', `Bearer ${token}`)
        .expect(422);

      expect(validationRes.body).toMatchObject({
        error: {
          code: 'VALIDATION_ERROR',
          details: [{ field: 'entityType' }],
        },
        meta: {
          statusCode: 422,
        },
      });

      const notFoundRes = await request(app.getHttpServer())
        .get('/api/v1/does-not-exist')
        .expect(404);

      expect(notFoundRes.body).toMatchObject({
        error: {
          code: 'NOT_FOUND',
        },
        meta: {
          statusCode: 404,
        },
      });
    });

    it('serves OpenAPI JSON at /api/docs-json when SWAGGER_ENABLED=true and enforces CORS allowlist', async () => {
      const docsRes = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);
      expect(docsRes.body.openapi).toBeDefined();
      expect(docsRes.body.paths['/api/v1/health']).toBeDefined();

      const allowedCors = await request(app.getHttpServer())
        .get('/api/v1/health')
        .set('Origin', TEST_ALLOWED_ORIGIN)
        .expect(200);
      expect(allowedCors.headers['access-control-allow-origin']).toBe(
        TEST_ALLOWED_ORIGIN,
      );
      expect(allowedCors.headers['access-control-allow-credentials']).toBe(
        'true',
      );

      const blockedCors = await request(app.getHttpServer())
        .get('/api/v1/health')
        .set('Origin', TEST_BLOCKED_ORIGIN)
        .expect(200);
      expect(blockedCors.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('GET /api/v1/statuses requires auth and returns seeded English statuses', async () => {
      await request(app.getHttpServer()).get('/api/v1/statuses').expect(401);

      const tokenEn = await loginAsSeedAdmin(app);

      const allRes = await request(app.getHttpServer())
        .get('/api/v1/statuses')
        .set('Authorization', `Bearer ${tokenEn}`)
        .expect(200);
      expect(allRes.body.data).toHaveLength(9);

      const clientEn = await request(app.getHttpServer())
        .get('/api/v1/statuses?entityType=client')
        .set('Authorization', `Bearer ${tokenEn}`)
        .expect(200);
      expect(clientEn.body.data).toHaveLength(2);
      expect(clientEn.body.data[0]).toMatchObject({
        entityType: 'client',
        code: 'active',
        label: 'Active',
        isDefault: true,
      });
    });
  });

  describe('HEALTH_DETAILS=false', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await bootE2eApp({ HEALTH_DETAILS: 'false' });
    });

    afterAll(async () => {
      if (app) {
        await app.close();
      }
    });

    it('GET /api/v1/health hides backend and database when HEALTH_DETAILS=false', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health')
        .expect(200);

      expect(res.body.data.status).toBe('ok');
      expect(res.body.data.backend).toBeUndefined();
      expect(res.body.data.database).toBeUndefined();
    });
  });

  describe('APP_LOCALE=es', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await bootE2eApp({ APP_LOCALE: 'es' });
    });

    afterAll(async () => {
      if (app) {
        await app.close();
      }
    });

    it('localizes validation and HTTP error messages while keeping error codes invariant', async () => {
      const token = await loginAsSeedAdmin(app);

      const validationRes = await request(app.getHttpServer())
        .get('/api/v1/statuses?entityType=invalid_type')
        .set('Authorization', `Bearer ${token}`)
        .expect(422);

      expect(validationRes.body).toMatchObject({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Los datos proporcionados no son válidos.',
          details: [
            {
              field: 'entityType',
              message:
                'entityType debe ser uno de: user, client, report_export',
            },
          ],
        },
        meta: {
          statusCode: 422,
        },
      });

      const notFoundRes = await request(app.getHttpServer())
        .get('/api/v1/does-not-exist')
        .expect(404);

      expect(notFoundRes.body).toMatchObject({
        error: {
          code: 'NOT_FOUND',
          message: 'Recurso no encontrado.',
        },
        meta: {
          statusCode: 404,
        },
      });
    });

    it('GET /api/v1/statuses returns localized Spanish statuses', async () => {
      const tokenEs = await loginAsSeedAdmin(app);
      const clientEs = await request(app.getHttpServer())
        .get('/api/v1/statuses?entityType=client')
        .set('Authorization', `Bearer ${tokenEs}`)
        .expect(200);
      expect(clientEs.body.data[0]).toMatchObject({
        entityType: 'client',
        code: 'active',
        label: 'Activo',
        isDefault: true,
      });
    });
  });
});
