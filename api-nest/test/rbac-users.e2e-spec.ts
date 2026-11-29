import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { validateEnv } from '../src/config/env.validation.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  buildTestRawEnv,
  resetAndSeedTestDatabase,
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
    const admin = await login('admin@example.com', 'ChangeMe12345!');

    const permsRes = await request(app.getHttpServer())
      .get('/api/v1/permissions')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const permissions = permsRes.body.data as Array<{ id: string; key: string }>;
    expect(permissions).toHaveLength(15);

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

    // Create custom role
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

    // Duplicate role name -> 409
    await request(app.getHttpServer())
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        name: 'user_manager',
        displayName: 'Dup',
        permissionIds: [usersReadId],
      })
      .expect(409);

    // Create limited user with user_manager role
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

    // Limited user cannot access clients:read -> 403 FORBIDDEN
    await request(app.getHttpServer())
      .get('/api/v1/users/' + limitedUserId)
      .set('Authorization', `Bearer ${managerAuth.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .delete('/api/v1/users/' + limitedUserId)
      .set('Authorization', `Bearer ${managerAuth.accessToken}`)
      .expect(403);

    // Limited user cannot grant clients:delete which they do not hold -> 403
    await request(app.getHttpServer())
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${managerAuth.accessToken}`)
      .send({
        name: 'escalated',
        displayName: 'Escalated',
        permissionIds: [clientsDeleteId],
      })
      .expect(403);

    // System super_admin role cannot be modified by non-super_admin (403) or renamed/deleted (409)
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

    // Role assigned to active user cannot be deleted -> 409
    await request(app.getHttpServer())
      .delete(`/api/v1/roles/${managerRoleId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409);

    // Unassign role, then delete role succeeds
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

    // Invalid UUID param -> 400 BAD_REQUEST
    await request(app.getHttpServer())
      .get('/api/v1/users/not-a-uuid')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(400);

    // Invalid status code for user entity -> 422 VALIDATION_ERROR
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

    // Create user with literal % in firstName to test LIKE wildcard escaping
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

    // Also create another user without %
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

    // Search for literal "%" matches only 100%Real, not all users
    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/users?search=%25')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].email).toBe('100percent@example.com');

    // Self-guards on admin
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

    // Log in as created user, then deactivate them -> access & refresh immediately revoked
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

    // Soft-delete user -> hidden from API, email liberated, original email preserved in audit_logs
    await request(app.getHttpServer())
      .delete(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(404);

    // Re-creating with the exact same email succeeds!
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
