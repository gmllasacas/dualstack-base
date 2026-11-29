import * as bcrypt from 'bcrypt';
import type { DataSource, EntityManager } from 'typeorm';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import {
  CANONICAL_PERMISSIONS,
  CANONICAL_STATUSES,
} from './canonical-data.js';

export interface SeedSummary {
  statusesCount: number;
  permissionsCount: number;
  superAdminRoleId: string;
  adminUserId: string;
}

const BCRYPT_COST = 12;

async function upsertStatuses(
  manager: EntityManager,
  isMysql: boolean,
  now: Date,
): Promise<Map<string, string>> {
  const statusMap = new Map<string, string>();

  for (const status of CANONICAL_STATUSES) {
    const existing = await manager
      .createQueryBuilder()
      .select('s.id', 'id')
      .from('statuses', 's')
      .where('s.entity_type = :entityType AND s.code = :code', {
        entityType: status.entityType,
        code: status.code,
      })
      .getRawOne<{ id: string }>();

    const isDefaultValue = isMysql ? (status.isDefault ? 1 : 0) : status.isDefault;

    if (existing) {
      await manager
        .createQueryBuilder()
        .update('statuses')
        .set({
          label: status.label,
          description: status.description,
          sort_order: status.sortOrder,
          is_default: isDefaultValue,
          updated_at: now,
        })
        .where('id = :id', { id: existing.id })
        .execute();
      statusMap.set(`${status.entityType}:${status.code}`, existing.id);
    } else {
      const id = generateUuidV7();
      await manager
        .createQueryBuilder()
        .insert()
        .into('statuses')
        .values({
          id,
          entity_type: status.entityType,
          code: status.code,
          label: status.label,
          description: status.description,
          sort_order: status.sortOrder,
          is_default: isDefaultValue,
          created_at: now,
          updated_at: now,
        })
        .execute();
      statusMap.set(`${status.entityType}:${status.code}`, id);
    }
  }

  return statusMap;
}

async function upsertPermissions(
  manager: EntityManager,
  now: Date,
): Promise<string[]> {
  const permissionIds: string[] = [];

  for (const perm of CANONICAL_PERMISSIONS) {
    const existing = await manager
      .createQueryBuilder()
      .select('p.id', 'id')
      .from('permissions', 'p')
      .where('p.key = :key', { key: perm.key })
      .getRawOne<{ id: string }>();

    if (existing) {
      await manager
        .createQueryBuilder()
        .update('permissions')
        .set({
          module: perm.module,
          description: perm.description,
        })
        .where('id = :id', { id: existing.id })
        .execute();
      permissionIds.push(existing.id);
    } else {
      const id = generateUuidV7();
      await manager
        .createQueryBuilder()
        .insert()
        .into('permissions')
        .values({
          id,
          key: perm.key,
          module: perm.module,
          description: perm.description,
          created_at: now,
        })
        .execute();
      permissionIds.push(id);
    }
  }

  return permissionIds;
}

async function upsertSuperAdminRole(
  manager: EntityManager,
  isMysql: boolean,
  permissionIds: string[],
  now: Date,
): Promise<string> {
  const existingRole = await manager
    .createQueryBuilder()
    .select('r.id', 'id')
    .from('roles', 'r')
    .where('r.name = :name', { name: 'super_admin' })
    .getRawOne<{ id: string }>();

  const isSystemValue = isMysql ? 1 : true;
  let roleId: string;

  if (existingRole) {
    roleId = existingRole.id;
    await manager
      .createQueryBuilder()
      .update('roles')
      .set({
        display_name: 'Super Admin',
        description: 'Full system access',
        is_system: isSystemValue,
        updated_at: now,
      })
      .where('id = :id', { id: roleId })
      .execute();
  } else {
    roleId = generateUuidV7();
    await manager
      .createQueryBuilder()
      .insert()
      .into('roles')
      .values({
        id: roleId,
        name: 'super_admin',
        display_name: 'Super Admin',
        description: 'Full system access',
        is_system: isSystemValue,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }

  const existingLinks = await manager
    .createQueryBuilder()
    .select('rp.permission_id', 'permissionId')
    .from('role_permissions', 'rp')
    .where('rp.role_id = :roleId', { roleId })
    .getRawMany<{ permissionId: string }>();

  const linkedSet = new Set(existingLinks.map((row) => row.permissionId));
  for (const permissionId of permissionIds) {
    if (!linkedSet.has(permissionId)) {
      await manager
        .createQueryBuilder()
        .insert()
        .into('role_permissions')
        .values({
          role_id: roleId,
          permission_id: permissionId,
          created_at: now,
        })
        .execute();
    }
  }

  return roleId;
}

async function upsertAdminUser(
  manager: EntityManager,
  env: AppEnv,
  activeUserStatusId: string,
  superAdminRoleId: string,
  now: Date,
): Promise<string> {
  const email = env.SEED_ADMIN_EMAIL.toLowerCase();
  const passwordHash = await bcrypt.hash(env.SEED_ADMIN_PASSWORD, BCRYPT_COST);

  const existingUser = await manager
    .createQueryBuilder()
    .select('u.id', 'id')
    .from('users', 'u')
    .where('u.email = :email AND u.deleted_at IS NULL', { email })
    .getRawOne<{ id: string }>();

  let userId: string;
  if (existingUser) {
    userId = existingUser.id;
    await manager
      .createQueryBuilder()
      .update('users')
      .set({
        password_hash: passwordHash,
        status_id: activeUserStatusId,
        updated_at: now,
      })
      .where('id = :id', { id: userId })
      .execute();
  } else {
    userId = generateUuidV7();
    await manager
      .createQueryBuilder()
      .insert()
      .into('users')
      .values({
        id: userId,
        email,
        password_hash: passwordHash,
        first_name: 'System',
        last_name: 'Admin',
        status_id: activeUserStatusId,
        token_version: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }

  const existingUserRole = await manager
    .createQueryBuilder()
    .select('ur.role_id', 'roleId')
    .from('user_roles', 'ur')
    .where('ur.user_id = :userId AND ur.role_id = :roleId', {
      userId,
      roleId: superAdminRoleId,
    })
    .getRawOne<{ roleId: string }>();

  if (!existingUserRole) {
    await manager
      .createQueryBuilder()
      .insert()
      .into('user_roles')
      .values({
        user_id: userId,
        role_id: superAdminRoleId,
        created_at: now,
      })
      .execute();
  }

  return userId;
}

/**
 * Idempotently seeds canonical statuses, permissions, super_admin role,
 * and the initial administrator user across PostgreSQL and MySQL.
 */
export async function seedDatabase(
  dataSource: DataSource,
  env: AppEnv,
): Promise<SeedSummary> {
  const isMysql = dataSource.options.type === 'mysql';
  const now = new Date();

  return dataSource.transaction(async (manager) => {
    const statusMap = await upsertStatuses(manager, isMysql, now);
    const activeUserStatusId = statusMap.get('user:active');
    if (!activeUserStatusId) {
      throw new Error('Failed to resolve canonical user:active status');
    }

    const permissionIds = await upsertPermissions(manager, now);
    const superAdminRoleId = await upsertSuperAdminRole(
      manager,
      isMysql,
      permissionIds,
      now,
    );
    const adminUserId = await upsertAdminUser(
      manager,
      env,
      activeUserStatusId,
      superAdminRoleId,
      now,
    );

    return {
      statusesCount: statusMap.size,
      permissionsCount: permissionIds.length,
      superAdminRoleId,
      adminUserId,
    };
  });
}
