import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import type { AuthenticatedUser } from './types/auth.types.js';

interface RawUserAuthRow {
  id: string;
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  status: string;
  tokenVersion: number | string;
  lastLoginAt: Date | string | null;
  createdAt: Date | string | null;
}

export interface UserWithAuthSecrets extends AuthenticatedUser {
  passwordHash: string;
}

function toIsoOrNull(value: Date | string | null): string | null {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

@Injectable()
export class AuthUserRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async findByIdWithAccess(userId: string): Promise<AuthenticatedUser | null> {
    const row = await this.dataSource
      .createQueryBuilder()
      .select([
        'u.id AS "id"',
        'u.email AS "email"',
        'u.first_name AS "firstName"',
        'u.last_name AS "lastName"',
        'u.avatar_url AS "avatarUrl"',
        's.code AS "status"',
        'u.token_version AS "tokenVersion"',
        'u.last_login_at AS "lastLoginAt"',
        'u.created_at AS "createdAt"',
      ])
      .from('users', 'u')
      .innerJoin('statuses', 's', 's.id = u.status_id')
      .where('u.id = :userId AND u.deleted_at IS NULL', { userId })
      .getRawOne<Omit<RawUserAuthRow, 'passwordHash'>>();

    if (!row) {
      return null;
    }

    const { roles, permissions } = await this.loadRolesAndPermissions(row.id);
    return {
      id: row.id,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      avatarUrl: row.avatarUrl ?? null,
      status: row.status,
      tokenVersion: Number(row.tokenVersion),
      lastLoginAt: toIsoOrNull(row.lastLoginAt),
      createdAt: toIsoOrNull(row.createdAt),
      roles,
      permissions,
    };
  }

  async findByEmailForLogin(email: string): Promise<UserWithAuthSecrets | null> {
    const normalizedEmail = email.trim().toLowerCase();
    const row = await this.dataSource
      .createQueryBuilder()
      .select([
        'u.id AS "id"',
        'u.email AS "email"',
        'u.password_hash AS "passwordHash"',
        'u.first_name AS "firstName"',
        'u.last_name AS "lastName"',
        'u.avatar_url AS "avatarUrl"',
        's.code AS "status"',
        'u.token_version AS "tokenVersion"',
        'u.last_login_at AS "lastLoginAt"',
        'u.created_at AS "createdAt"',
      ])
      .from('users', 'u')
      .innerJoin('statuses', 's', 's.id = u.status_id')
      .where('u.email = :email AND u.deleted_at IS NULL', {
        email: normalizedEmail,
      })
      .getRawOne<RawUserAuthRow>();

    if (!row) {
      return null;
    }

    const { roles, permissions } = await this.loadRolesAndPermissions(row.id);
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.passwordHash,
      firstName: row.firstName,
      lastName: row.lastName,
      avatarUrl: row.avatarUrl ?? null,
      status: row.status,
      tokenVersion: Number(row.tokenVersion),
      lastLoginAt: toIsoOrNull(row.lastLoginAt),
      createdAt: toIsoOrNull(row.createdAt),
      roles,
      permissions,
    };
  }

  async findPasswordHashById(userId: string): Promise<string | null> {
    const row = await this.dataSource
      .createQueryBuilder()
      .select('u.password_hash', 'passwordHash')
      .from('users', 'u')
      .where('u.id = :userId AND u.deleted_at IS NULL', { userId })
      .getRawOne<{ passwordHash: string }>();

    return row?.passwordHash ?? null;
  }

  async updateLastLogin(
    userId: string,
    now: Date,
    manager?: EntityManager,
  ): Promise<void> {
    const executor = manager ?? this.dataSource.manager;
    await executor
      .createQueryBuilder()
      .update('users')
      .set({ last_login_at: now, updated_at: now })
      .where('id = :userId', { userId })
      .execute();
  }

  async incrementTokenVersion(
    userId: string,
    now: Date,
    manager?: EntityManager,
  ): Promise<void> {
    const executor = manager ?? this.dataSource.manager;
    await executor
      .createQueryBuilder()
      .update('users')
      .set({
        token_version: () => 'token_version + 1',
        updated_at: now,
      })
      .where('id = :userId', { userId })
      .execute();
  }

  async updatePasswordHash(
    userId: string,
    passwordHash: string,
    now: Date,
    manager?: EntityManager,
  ): Promise<void> {
    const executor = manager ?? this.dataSource.manager;
    await executor
      .createQueryBuilder()
      .update('users')
      .set({
        password_hash: passwordHash,
        token_version: () => 'token_version + 1',
        updated_at: now,
      })
      .where('id = :userId', { userId })
      .execute();
  }

  private async loadRolesAndPermissions(userId: string): Promise<{
    roles: string[];
    permissions: string[];
  }> {
    const roleRows = await this.dataSource
      .createQueryBuilder()
      .select('r.name', 'name')
      .from('roles', 'r')
      .innerJoin('user_roles', 'ur', 'ur.role_id = r.id')
      .where('ur.user_id = :userId', { userId })
      .orderBy('r.name', 'ASC')
      .getRawMany<{ name: string }>();

    const permissionRows = await this.dataSource
      .createQueryBuilder()
      .select('DISTINCT p.key', 'key')
      .from('permissions', 'p')
      .innerJoin('role_permissions', 'rp', 'rp.permission_id = p.id')
      .innerJoin('user_roles', 'ur', 'ur.role_id = rp.role_id')
      .where('ur.user_id = :userId', { userId })
      .orderBy('p.key', 'ASC')
      .getRawMany<{ key: string }>();

    return {
      roles: roleRows.map((r) => r.name),
      permissions: permissionRows.map((p) => p.key),
    };
  }
}
