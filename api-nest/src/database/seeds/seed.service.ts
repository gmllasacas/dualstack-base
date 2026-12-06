import * as bcrypt from 'bcrypt';
import type { DataSource, EntityManager } from 'typeorm';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import {
  CANONICAL_CONFIGURATIONS,
  CANONICAL_PERMISSIONS,
  CANONICAL_ROLES,
  CANONICAL_STATUSES,
  type CanonicalRoleSeed,
} from './canonical-data.js';

export interface SeedSummary {
  statusesCount: number;
  permissionsCount: number;
  rolesCount: number;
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
): Promise<Map<string, string>> {
  const permissionMap = new Map<string, string>();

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
      permissionMap.set(perm.key, existing.id);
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
      permissionMap.set(perm.key, id);
    }
  }

  return permissionMap;
}

async function upsertRole(
  manager: EntityManager,
  isMysql: boolean,
  role: CanonicalRoleSeed,
  permissionMap: Map<string, string>,
  now: Date,
): Promise<string> {
  const existingRole = await manager
    .createQueryBuilder()
    .select('r.id', 'id')
    .from('roles', 'r')
    .where('r.name = :name', { name: role.name })
    .getRawOne<{ id: string }>();

  const isSystemValue = isMysql ? (role.isSystem ? 1 : 0) : role.isSystem;
  let roleId: string;

  if (existingRole) {
    roleId = existingRole.id;
    await manager
      .createQueryBuilder()
      .update('roles')
      .set({
        display_name: role.displayName,
        description: role.description,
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
        name: role.name,
        display_name: role.displayName,
        description: role.description,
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
  for (const key of role.permissionKeys) {
    const permissionId = permissionMap.get(key);
    if (permissionId && !linkedSet.has(permissionId)) {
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

async function upsertRoles(
  manager: EntityManager,
  isMysql: boolean,
  permissionMap: Map<string, string>,
  now: Date,
): Promise<Map<string, string>> {
  const roleMap = new Map<string, string>();
  for (const role of CANONICAL_ROLES) {
    const id = await upsertRole(manager, isMysql, role, permissionMap, now);
    roleMap.set(role.name, id);
  }
  return roleMap;
}

async function upsertSeedUser(
  manager: EntityManager,
  params: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
    activeUserStatusId: string;
    roleId: string;
    now: Date;
  },
): Promise<string> {
  const {
    email,
    passwordHash,
    firstName,
    lastName,
    activeUserStatusId,
    roleId,
    now,
  } = params;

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
        first_name: firstName,
        last_name: lastName,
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
      roleId,
    })
    .getRawOne<{ roleId: string }>();

  if (!existingUserRole) {
    await manager
      .createQueryBuilder()
      .insert()
      .into('user_roles')
      .values({
        user_id: userId,
        role_id: roleId,
        created_at: now,
      })
      .execute();
  }

  return userId;
}

async function upsertConfigurations(
  manager: EntityManager,
  isMysql: boolean,
  now: Date,
): Promise<number> {
  let count = 0;

  for (const cfg of CANONICAL_CONFIGURATIONS) {
    const existing = await manager
      .createQueryBuilder()
      .select('c.id', 'id')
      .from('configurations', 'c')
      .where('c.key = :key', { key: cfg.key })
      .getRawOne<{ id: string }>();

    if (!existing) {
      await manager
        .createQueryBuilder()
        .insert()
        .into('configurations')
        .values({
          id: generateUuidV7(),
          key: cfg.key,
          value: cfg.value,
          value_type: cfg.valueType,
          group: cfg.group,
          description: cfg.description,
          is_public: isMysql ? (cfg.isPublic ? 1 : 0) : cfg.isPublic,
          updated_by: null,
          created_at: now,
          updated_at: now,
        })
        .execute();
    }
    count += 1;
  }

  return count;
}

/**
 * Idempotently seeds canonical statuses, permissions, roles (super_admin, admin, viewer),
 * configurations, and the initial administrator users across PostgreSQL and MySQL.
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

    const permissionMap = await upsertPermissions(manager, now);
    const roleMap = await upsertRoles(manager, isMysql, permissionMap, now);
    const superAdminRoleId = roleMap.get('super_admin');
    const adminRoleId = roleMap.get('admin');
    if (!superAdminRoleId || !adminRoleId) {
      throw new Error('Failed to resolve canonical super_admin or admin role');
    }

    await upsertConfigurations(manager, isMysql, now);

    const superAdminEmail = env.SEED_SUPER_ADMIN_EMAIL.toLowerCase();
    const superAdminPasswordHash = await bcrypt.hash(
      env.SEED_SUPER_ADMIN_PASSWORD,
      BCRYPT_COST,
    );

    const adminUserId = await upsertSeedUser(manager, {
      email: superAdminEmail,
      passwordHash: superAdminPasswordHash,
      firstName: 'System',
      lastName: 'Super Admin',
      activeUserStatusId,
      roleId: superAdminRoleId,
      now,
    });

    const standardAdminEmail = env.SEED_ADMIN_EMAIL.toLowerCase();
    if (superAdminEmail !== standardAdminEmail) {
      const standardAdminPasswordHash = await bcrypt.hash(
        env.SEED_ADMIN_PASSWORD,
        BCRYPT_COST,
      );
      await upsertSeedUser(manager, {
        email: standardAdminEmail,
        passwordHash: standardAdminPasswordHash,
        firstName: 'Standard',
        lastName: 'Admin',
        activeUserStatusId,
        roleId: adminRoleId,
        now,
      });
    }

    return {
      statusesCount: statusMap.size,
      permissionsCount: permissionMap.size,
      rolesCount: roleMap.size,
      superAdminRoleId,
      adminUserId,
    };
  });
}
