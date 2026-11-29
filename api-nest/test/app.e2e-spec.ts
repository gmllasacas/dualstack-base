import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { generateUuidV7, isValidUuid } from '../src/common/utils/uuid.util.js';
import {
  buildTestEnv,
  resetAndSeedTestDatabase,
  TEST_ALLOWED_ORIGIN,
  TEST_BLOCKED_ORIGIN,
} from './test-db.js';

describe('Core Infrastructure (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    await resetAndSeedTestDatabase();
  });

  async function bootApp(overrides: Record<string, string> = {}) {
    const validatedConfig = buildTestEnv(overrides);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(validatedConfig))
      .compile();

    const instance =
      moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(instance);
    await instance.init();
    return instance;
  }

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('GET /api/v1/health returns detailed status when HEALTH_DETAILS=true', async () => {
    app = await bootApp({ HEALTH_DETAILS: 'true' });

    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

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

  it('GET /api/v1/health hides backend and database when HEALTH_DETAILS=false', async () => {
    app = await bootApp({ HEALTH_DETAILS: 'false' });

    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.backend).toBeUndefined();
    expect(res.body.data.database).toBeUndefined();
  });

  it('validates X-Request-Id and regenerates invalid values', async () => {
    app = await bootApp();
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

  async function loginAsSeedAdmin(instance: NestExpressApplication): Promise<string> {
    const loginRes = await request(instance.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@example.com',
        password: 'ChangeMe12345!',
      })
      .expect(200);
    return loginRes.body.data.accessToken as string;
  }

  it('returns 422 VALIDATION_ERROR and 404 NOT_FOUND in CONTRACT.md envelope', async () => {
    app = await bootApp();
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
    app = await bootApp({ SWAGGER_ENABLED: 'true' });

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
    expect(allowedCors.headers['access-control-allow-credentials']).toBe('true');

    const blockedCors = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('Origin', TEST_BLOCKED_ORIGIN)
      .expect(200);
    expect(blockedCors.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('localizes validation and HTTP error messages when APP_LOCALE=es while keeping error codes invariant', async () => {
    app = await bootApp({ APP_LOCALE: 'es' });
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
            message: 'entityType debe ser uno de: user, client, report_export',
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

  it('GET /api/v1/statuses requires auth and returns seeded statuses localized via APP_LOCALE', async () => {
    app = await bootApp({ APP_LOCALE: 'en' });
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
    await app.close();

    app = await bootApp({ APP_LOCALE: 'es' });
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
