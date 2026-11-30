import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  bootE2eApp,
  buildTestRawEnv,
  resetAndSeedTestRows,
} from './test-db.js';

describe('Clients CRUD Blueprint (e2e)', () => {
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

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  it('enforces RBAC permissions on clients endpoints (viewer can read but not mutate)', async () => {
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
        email: 'viewer@example.com',
        password: 'ViewerPassword123!',
        firstName: 'View',
        lastName: 'Only',
        roleIds: [viewerRoleId],
      })
      .expect(201);

    const viewerToken = await login('viewer@example.com', 'ViewerPassword123!');

    await request(app.getHttpServer())
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Blocked', email: 'blocked@acme.example' })
      .expect(403);
  });

  it('supports full clients CRUD, search wildcard escaping, audit diffs, and email liberation', async () => {
    const adminToken = await login('admin@example.com', 'ChangeMe12345!');

    await request(app.getHttpServer())
      .get('/api/v1/clients/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bad Status',
        email: 'bad@acme.example',
        status: 'suspended',
      })
      .expect(422);

    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Acme Corp',
        email: 'contact@acme.example',
        phone: '+1-555-0100',
        company: '100% Holdings',
        notes: 'Enterprise tier',
      })
      .expect(201);

    const clientId = createdRes.body.data.id as string;
    expect(createdRes.body.data).toMatchObject({
      name: 'Acme Corp',
      email: 'contact@acme.example',
      status: 'active',
      createdBy: {
        email: 'admin@example.com',
      },
    });

    await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Acme Duplicate',
        email: 'contact@acme.example',
      })
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Beta LLC',
        email: 'hello@beta.example',
        company: 'Beta Group',
        status: 'inactive',
      })
      .expect(201);

    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/clients?search=%25')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].id).toBe(clientId);

    const inactiveRes = await request(app.getHttpServer())
      .get('/api/v1/clients?status=inactive&sortBy=name&sortOrder=asc')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(inactiveRes.body.data).toHaveLength(1);
    expect(inactiveRes.body.data[0].email).toBe('hello@beta.example');

    await request(app.getHttpServer())
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'hello@beta.example' })
      .expect(409);

    const updatedRes = await request(app.getHttpServer())
      .patch(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        company: 'Acme Global',
        status: 'inactive',
        notes: null,
      })
      .expect(200);
    expect(updatedRes.body.data).toMatchObject({
      company: 'Acme Global',
      status: 'inactive',
      notes: null,
    });

    await request(app.getHttpServer())
      .delete(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/clients/${clientId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    const recreatedRes = await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Acme Reborn',
        email: 'contact@acme.example',
      })
      .expect(201);
    expect(recreatedRes.body.data.id).not.toBe(clientId);

    const ds = new DataSource(createDataSourceOptions(rawEnv));
    await ds.initialize();
    try {
      const updatedAudits = await ds.query(
        "SELECT changes FROM audit_logs WHERE action = 'CLIENT_UPDATED'",
      );
      expect(updatedAudits).toHaveLength(1);
      const updChanges =
        typeof updatedAudits[0].changes === 'string'
          ? JSON.parse(updatedAudits[0].changes)
          : updatedAudits[0].changes;
      expect(updChanges.before.status).toBe('active');
      expect(updChanges.after.status).toBe('inactive');

      const deletedAudits = await ds.query(
        "SELECT changes FROM audit_logs WHERE action = 'CLIENT_DELETED'",
      );
      expect(deletedAudits).toHaveLength(1);
      const delChanges =
        typeof deletedAudits[0].changes === 'string'
          ? JSON.parse(deletedAudits[0].changes)
          : deletedAudits[0].changes;
      expect(delChanges.before.email).toBe('contact@acme.example');
    } finally {
      await ds.destroy();
    }
  });

  it('returns 409 CONFLICT instead of 500 on concurrent duplicate email creation', async () => {
    const adminToken = await login('admin@example.com', 'ChangeMe12345!');

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Race A', email: 'concurrent-race@acme.example' }),
      request(app.getHttpServer())
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Race B', email: 'concurrent-race@acme.example' }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    const failed = resA.status === 409 ? resA : resB;
    expect(failed.body.error.code).toBe('CONFLICT');
  });
});
