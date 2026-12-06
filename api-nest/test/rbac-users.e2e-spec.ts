import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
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

describe('RBAC & Users (e2e)', () => {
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

  async function login(email: string, password: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return {
      accessToken: res.body.data.accessToken as string,
      refreshToken: extractCookieValue(res.headers['set-cookie'], 'refresh_token'),
      user: res.body.data.user as { id: string },
    };
  }

  it('manages roles & permissions with escalation guards and delete protection', async () => {
    const admin = await login('superadmin@example.com', 'ChangeMe12345!');

    const permsRes = await request(app.getHttpServer())
      .get('/api/v1/permissions')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const permissions = permsRes.body.data as Array<{ id: string; key: string }>;
    expect(permissions).toHaveLength(17);

    const seededRolesRes = await request(app.getHttpServer())
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const seededRoles = seededRolesRes.body.data as Array<{
      name: string;
      isSystem: boolean;
      permissions: Array<{ key: string }>;
    }>;
    const viewerRole = seededRoles.find((r) => r.name === 'viewer');
    expect(viewerRole).toBeDefined();
    expect(viewerRole?.isSystem).toBe(false);
    expect(viewerRole?.permissions.map((p) => p.key)).toEqual([
      'clients:read',
      'reports:read',
    ]);

    const usersReadId = permissions.find((p) => p.key === 'users:read')!.id;
    const usersCreateId = permissions.find((p) => p.key === 'users:create')!.id;
    const rolesCreateId = permissions.find((p) => p.key === 'roles:create')!.id;
    const rolesUpdateId = permissions.find((p) => p.key === 'roles:update')!.id;
    const rolesReadId = permissions.find((p) => p.key === 'roles:read')!.id;
    const clientsDeleteId = permissions.find((p) => p.key === 'clients:delete')!.id;

    const roleCreateRes = await request(app.getHttpServer())
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        name: 'user_manager',
        displayName: 'User Manager',
        description: 'Can view/create users and manage limited roles',
        permissionIds: [usersReadId, usersCreateId, rolesReadId, rolesCreateId, rolesUpdateId],
      })
      .expect(201);
    const managerRoleId = roleCreateRes.body.data.id as string;
    expect(roleCreateRes.body.data.isSystem).toBe(false);

    await request(app.getHttpServer())
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        name: 'user_manager',
        displayName: 'Dup',
        permissionIds: [usersReadId],
      })
      .expect(409);

    const limitedUserRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        email: 'manager@example.com',
        password: 'ManagerPassword123!',
        firstName: 'Limited',
        lastName: 'Manager',
        roleIds: [managerRoleId],
      })
      .expect(201);
    const limitedUserId = limitedUserRes.body.data.id as string;

    const managerAuth = await login('manager@example.com', 'ManagerPassword123!');

    await request(app.getHttpServer())
      .get('/api/v1/users/' + limitedUserId)
      .set('Authorization', `Bearer ${managerAuth.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .delete('/api/v1/users/' + limitedUserId)
      .set('Authorization', `Bearer ${managerAuth.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${managerAuth.accessToken}`)
      .send({
        name: 'escalated',
        displayName: 'Escalated',
        permissionIds: [clientsDeleteId],
      })
      .expect(403);

    const rolesList = await request(app.getHttpServer())
      .get('/api/v1/roles?search=super_admin')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const superAdminRoleId = rolesList.body.data[0].id as string;

    await request(app.getHttpServer())
      .patch(`/api/v1/roles/${superAdminRoleId}`)
      .set('Authorization', `Bearer ${managerAuth.accessToken}`)
      .send({ displayName: 'Hacked' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/roles/${superAdminRoleId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'renamed_admin' })
      .expect(409);

    await request(app.getHttpServer())
      .patch(`/api/v1/roles/${superAdminRoleId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ permissionIds: [usersReadId] })
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/api/v1/roles/${superAdminRoleId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/api/v1/roles/${managerRoleId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409);

    await request(app.getHttpServer())
      .put(`/api/v1/users/${limitedUserId}/roles`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ roleIds: [] })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/roles/${managerRoleId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/roles/${managerRoleId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(404);
  });

  it('supports users CRUD, wildcard-escaped search, session revocation, self-guards, and email liberation', async () => {
    const admin = await login('admin@example.com', 'ChangeMe12345!');

    await request(app.getHttpServer())
      .get('/api/v1/users/not-a-uuid')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        email: 'badstatus@example.com',
        password: 'StrongPassword123!',
        firstName: 'Bad',
        lastName: 'Status',
        status: 'pending',
      })
      .expect(422);

    const userRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        email: '100percent@example.com',
        password: 'StrongPassword123!',
        firstName: '100%Real',
        lastName: 'User',
      })
      .expect(201);
    const createdUserId = userRes.body.data.id as string;
    expect(userRes.body.data.passwordHash).toBeUndefined();

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        email: 'plain@example.com',
        password: 'StrongPassword123!',
        firstName: 'Plain',
        lastName: 'User',
      })
      .expect(201);

    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/users?search=%25')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].email).toBe('100percent@example.com');

    await request(app.getHttpServer())
      .patch(`/api/v1/users/${admin.user.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'inactive' })
      .expect(409);

    await request(app.getHttpServer())
      .put(`/api/v1/users/${admin.user.id}/roles`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ roleIds: [] })
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/api/v1/users/${admin.user.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409);

    const userAuth = await login('100percent@example.com', 'StrongPassword123!');

    await request(app.getHttpServer())
      .patch(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'suspended' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${userAuth.accessToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', TEST_ALLOWED_ORIGIN)
      .set('X-Requested-With', 'fetch')
      .set('Cookie', `refresh_token=${userAuth.refreshToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .delete(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(404);

    const recreated = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        email: '100percent@example.com',
        password: 'StrongPassword123!',
        firstName: 'Reborn',
        lastName: 'User',
      })
      .expect(201);
    expect(recreated.body.data.id).not.toBe(createdUserId);

    const ds = new DataSource(createDataSourceOptions(rawEnv));
    await ds.initialize();
    try {
      const deletedAudits = await ds.query(
        "SELECT changes FROM audit_logs WHERE action = 'USER_DELETED'",
      );
      expect(deletedAudits).toHaveLength(1);
      const rawChanges = deletedAudits[0].changes;
      const changes =
        typeof rawChanges === 'string' ? JSON.parse(rawChanges) : rawChanges;
      expect(changes.before.email).toBe('100percent@example.com');
    } finally {
      await ds.destroy();
    }
  });
});
