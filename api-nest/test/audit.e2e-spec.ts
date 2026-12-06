import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { generateUuidV7 } from '../src/common/utils/uuid.util.js';
import {
  bootE2eApp,
  resetAndSeedTestRows,
} from './test-db.js';

describe('Audit Module (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    await resetAndSeedTestRows();
    app = await bootE2eApp();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  it('requires authentication and audit:read permission, and blocks mutations', async () => {
    await request(app.getHttpServer()).get('/api/v1/audit-logs').expect(401);

    const adminToken = await login('admin@example.com', 'ChangeMe12345!');

    const rolesRes = await request(app.getHttpServer())
      .get('/api/v1/roles?search=viewer')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const viewerRoleId = rolesRes.body.data[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'audit-viewer@example.com',
        password: 'ViewerPassword123!',
        firstName: 'Audit',
        lastName: 'Viewer',
        roleIds: [viewerRoleId],
      })
      .expect(201);

    const viewerToken = await login(
      'audit-viewer@example.com',
      'ViewerPassword123!',
    );

    await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(404);
  });

  it('lists and retrieves audit logs with filters, redaction, and soft-deleted actor hiding', async () => {
    const adminToken = await login('superadmin@example.com', 'ChangeMe12345!');

    const rolesRes = await request(app.getHttpServer())
      .get('/api/v1/roles?search=super_admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const superAdminRoleId = rolesRes.body.data[0].id as string;

    const actorRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'audit-actor@example.com',
        password: 'StrongPassword123!',
        firstName: 'Actor',
        lastName: 'User',
        roleIds: [superAdminRoleId],
      })
      .expect(201);
    const actorId = actorRes.body.data.id as string;

    const actorToken = await login('audit-actor@example.com', 'StrongPassword123!');

    const clientRes = await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${actorToken}`)
      .send({
        name: 'Audit Client',
        email: 'audit-client@example.com',
        company: '50%_SearchTest',
      })
      .expect(201);
    const clientId = clientRes.body.data.id as string;

    const now = new Date();
    const fromIso = new Date(now.getTime() - 60_000).toISOString();
    const toIso = new Date(now.getTime() + 60_000).toISOString();

    await request(app.getHttpServer())
      .get('/api/v1/audit-logs?from=not-a-date')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(422);

    await request(app.getHttpServer())
      .get(`/api/v1/audit-logs?from=${toIso}&to=${fromIso}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(422);

    const listRes = await request(app.getHttpServer())
      .get(
        `/api/v1/audit-logs?actorId=${actorId}&action=CLIENT_CREATED&resourceType=client&resourceId=${clientId}&from=${fromIso}&to=${toIso}&search=client`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(listRes.body.data).toHaveLength(1);
    const entry = listRes.body.data[0];
    expect(entry).toMatchObject({
      actorId,
      actor: {
        id: actorId,
        email: 'audit-actor@example.com',
        firstName: 'Actor',
        lastName: 'User',
      },
      action: 'CLIENT_CREATED',
      resourceType: 'client',
      resourceId: clientId,
      changes: {
        after: expect.objectContaining({
          name: 'Audit Client',
          email: 'audit-client@example.com',
        }),
      },
    });
    expect(listRes.body.meta).toMatchObject({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });

    await request(app.getHttpServer())
      .get('/api/v1/audit-logs/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .get(`/api/v1/audit-logs/${generateUuidV7()}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/audit-logs/${entry.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detailRes.body.data.id).toBe(entry.id);

    // Wildcard search must match literally without treating '%' as match-all.
    const wildcardRes = await request(app.getHttpServer())
      .get('/api/v1/audit-logs?search=%25')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(wildcardRes.body.data).toEqual([]);

    // Soft-delete the actor: audit row stays intact, actor summary hides deleted user.
    await request(app.getHttpServer())
      .delete(`/api/v1/users/${actorId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const afterDeleteRes = await request(app.getHttpServer())
      .get(`/api/v1/audit-logs/${entry.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(afterDeleteRes.body.data.actorId).toBe(actorId);
    expect(afterDeleteRes.body.data.actor).toBeNull();
  });
});
