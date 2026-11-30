import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { I18nService } from '../../common/i18n/i18n.service.js';
import { toIsoString } from '../../common/utils/date.util.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../common/utils/pagination.util.js';
import {
  escapeLikePattern,
  runWithUniqueConflict,
} from '../../common/utils/sql.util.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import type { CreateRoleDto } from './dto/create-role.dto.js';
import type {
  GetRolesQueryDto,
  RoleSortField,
} from './dto/get-roles-query.dto.js';
import type { UpdateRoleDto } from './dto/update-role.dto.js';

export interface PermissionItem {
  id: string;
  key: string;
  module: string;
  description: string | null;
}

export interface RoleItem {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
  permissions: PermissionItem[];
}

interface RawRoleRow {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  isSystem: boolean | number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

interface RawRolePermissionRow extends PermissionItem {
  roleId: string;
}

const ROLE_SORT_COLUMN_MAP: Record<RoleSortField, string> = {
  createdAt: 'r.created_at',
  name: 'r.name',
  displayName: 'r.display_name',
};

@Injectable()
export class RolesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly i18n: I18nService,
  ) {}

  async listPermissions(): Promise<PermissionItem[]> {
    const rows = await this.dataSource
      .createQueryBuilder()
      .select([
        'p.id AS "id"',
        'p.key AS "key"',
        'p.module AS "module"',
        'p.description AS "description"',
      ])
      .from('permissions', 'p')
      .orderBy('p.module', 'ASC')
      .addOrderBy('p.key', 'ASC')
      .getRawMany<PermissionItem>();

    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      module: row.module,
      description: row.description ?? null,
    }));
  }

  async findAll(
    query: GetRolesQueryDto,
  ): Promise<{ data: RoleItem[]; meta: PaginationMeta }> {
    const qb = this.dataSource
      .createQueryBuilder()
      .select([
        'r.id AS "id"',
        'r.name AS "name"',
        'r.display_name AS "displayName"',
        'r.description AS "description"',
        'r.is_system AS "isSystem"',
        'r.created_at AS "createdAt"',
        'r.updated_at AS "updatedAt"',
      ])
      .from('roles', 'r');

    if (query.search?.trim()) {
      const pattern = `%${escapeLikePattern(query.search.trim().toLowerCase())}%`;
      qb.where(
        "(LOWER(r.name) LIKE :pattern ESCAPE '!' OR LOWER(r.display_name) LIKE :pattern ESCAPE '!')",
        { pattern },
      );
    }

    const totalRow = await qb
      .clone()
      .select('COUNT(r.id)', 'total')
      .getRawOne<{ total: string | number }>();
    const total = Number(totalRow?.total ?? 0);

    const sortColumn = ROLE_SORT_COLUMN_MAP[query.sortBy] ?? 'r.created_at';
    const sortDirection = query.sortOrder === 'asc' ? 'ASC' : 'DESC';

    const rows = await qb
      .orderBy(sortColumn, sortDirection)
      .addOrderBy('r.id', 'ASC')
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getRawMany<RawRoleRow>();

    const permissionsByRole = await this.loadPermissionsForRoles(
      rows.map((r) => r.id),
    );

    return {
      data: rows.map((row) => ({
        id: row.id,
        name: row.name,
        displayName: row.displayName,
        description: row.description ?? null,
        isSystem: Boolean(row.isSystem),
        createdAt: toIsoString(row.createdAt),
        updatedAt: toIsoString(row.updatedAt),
        permissions: permissionsByRole.get(row.id) ?? [],
      })),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async findOne(id: string, manager?: EntityManager): Promise<RoleItem> {
    const executor = manager ?? this.dataSource.manager;
    const row = await executor
      .createQueryBuilder()
      .select([
        'r.id AS "id"',
        'r.name AS "name"',
        'r.display_name AS "displayName"',
        'r.description AS "description"',
        'r.is_system AS "isSystem"',
        'r.created_at AS "createdAt"',
        'r.updated_at AS "updatedAt"',
      ])
      .from('roles', 'r')
      .where('r.id = :id', { id })
      .getRawOne<RawRoleRow>();

    if (!row) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'i18n:errors.roleNotFound',
      });
    }

    const permissionsByRole = await this.loadPermissionsForRoles([row.id], executor);
    return {
      id: row.id,
      name: row.name,
      displayName: row.displayName,
      description: row.description ?? null,
      isSystem: Boolean(row.isSystem),
      createdAt: toIsoString(row.createdAt),
      updatedAt: toIsoString(row.updatedAt),
      permissions: permissionsByRole.get(row.id) ?? [],
    };
  }

  async create(
    dto: CreateRoleDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<RoleItem> {
    const name = dto.name.trim().toLowerCase();
    const existing = await this.dataSource
      .createQueryBuilder()
      .select('r.id', 'id')
      .from('roles', 'r')
      .where('r.name = :name', { name })
      .getRawOne<{ id: string }>();

    if (existing) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.roleNameAlreadyExists',
      });
    }

    const permissions = await this.resolveAndAuthorizePermissions(
      dto.permissionIds,
      actor,
    );

    const roleId = generateUuidV7();
    const now = new Date();
    const isMysql = this.dataSource.options.type === 'mysql';

    await runWithUniqueConflict(
      () =>
        this.dataSource.transaction(async (manager) => {
          await manager
            .createQueryBuilder()
            .insert()
            .into('roles')
            .values({
              id: roleId,
              name,
              display_name: dto.displayName.trim(),
              description: dto.description?.trim() ?? null,
              is_system: isMysql ? 0 : false,
              created_at: now,
              updated_at: now,
            })
            .execute();

          await this.insertRolePermissions(roleId, dto.permissionIds, now, manager);

          await this.auditService.record(
            {
              actorId: actor.id,
              action: 'ROLE_CREATED',
              resourceType: 'role',
              resourceId: roleId,
              changes: {
                after: {
                  id: roleId,
                  name,
                  displayName: dto.displayName.trim(),
                  description: dto.description?.trim() ?? null,
                  permissionKeys: permissions.map((p) => p.key),
                },
              },
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              requestId: meta.requestId,
            },
            manager,
          );
        }),
      'i18n:errors.roleNameAlreadyExists',
    );

    return this.findOne(roleId);
  }

  async update(
    id: string,
    dto: UpdateRoleDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<RoleItem> {
    const before = await this.findOne(id);
    const normalizedName = dto.name?.trim().toLowerCase();

    if (before.name === 'super_admin' && !actor.roles.includes('super_admin')) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.superAdminProtected',
      });
    }

    if (before.isSystem && normalizedName && normalizedName !== before.name) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.roleSystemProtected',
      });
    }

    if (normalizedName && normalizedName !== before.name) {
      const duplicate = await this.dataSource
        .createQueryBuilder()
        .select('r.id', 'id')
        .from('roles', 'r')
        .where('r.name = :name AND r.id != :id', { name: normalizedName, id })
        .getRawOne<{ id: string }>();

      if (duplicate) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'i18n:errors.roleNameAlreadyExists',
        });
      }
    }

    let nextPermissions: PermissionItem[] | null = null;
    if (dto.permissionIds !== undefined) {
      nextPermissions = await this.resolveAndAuthorizePermissions(
        dto.permissionIds,
        actor,
      );

      if (before.name === 'super_admin') {
        const nextKeySet = new Set(nextPermissions.map((p) => p.key));
        const losesAny = before.permissions.some((p) => !nextKeySet.has(p.key));
        if (losesAny) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message: 'i18n:errors.superAdminProtected',
          });
        }
      }
    }

    const now = new Date();
    const updatedName = normalizedName ?? before.name;
    const updatedDisplayName = dto.displayName?.trim() ?? before.displayName;
    const updatedDescription =
      dto.description === undefined
        ? before.description
        : dto.description === null
          ? null
          : dto.description.trim();

    await runWithUniqueConflict(
      () =>
        this.dataSource.transaction(async (manager) => {
          await manager
            .createQueryBuilder()
            .update('roles')
            .set({
              name: updatedName,
              display_name: updatedDisplayName,
              description: updatedDescription,
              updated_at: now,
            })
            .where('id = :id', { id })
            .execute();

          if (dto.permissionIds !== undefined) {
            await manager
              .createQueryBuilder()
              .delete()
              .from('role_permissions')
              .where('role_id = :roleId', { roleId: id })
              .execute();

            await this.insertRolePermissions(id, dto.permissionIds, now, manager);
          }

          await this.auditService.record(
            {
              actorId: actor.id,
              action: 'ROLE_UPDATED',
              resourceType: 'role',
              resourceId: id,
              changes: {
                before: {
                  name: before.name,
                  displayName: before.displayName,
                  description: before.description,
                  permissionKeys: before.permissions.map((p) => p.key),
                },
                after: {
                  name: updatedName,
                  displayName: updatedDisplayName,
                  description: updatedDescription,
                  permissionKeys: (nextPermissions ?? before.permissions).map(
                    (p) => p.key,
                  ),
                },
              },
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              requestId: meta.requestId,
            },
            manager,
          );
        }),
      'i18n:errors.roleNameAlreadyExists',
    );

    return this.findOne(id);
  }

  async remove(
    id: string,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<{ success: true }> {
    const existing = await this.findOne(id);

    if (existing.isSystem) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.roleSystemProtected',
      });
    }

    const activeAssignments = await this.dataSource
      .createQueryBuilder()
      .select('COUNT(ur.user_id)', 'total')
      .from('user_roles', 'ur')
      .innerJoin('users', 'u', 'u.id = ur.user_id')
      .where('ur.role_id = :roleId AND u.deleted_at IS NULL', { roleId: id })
      .getRawOne<{ total: string | number }>();

    if (Number(activeAssignments?.total ?? 0) > 0) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.roleInUse',
      });
    }

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .delete()
        .from('roles')
        .where('id = :id', { id })
        .execute();

      await this.auditService.record(
        {
          actorId: actor.id,
          action: 'ROLE_DELETED',
          resourceType: 'role',
          resourceId: id,
          changes: {
            before: {
              id: existing.id,
              name: existing.name,
              displayName: existing.displayName,
              permissionKeys: existing.permissions.map((p) => p.key),
            },
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    return { success: true };
  }

  /**
   * Validates that all requested roleIds exist (422 otherwise) and that the
   * actor is authorized to assign every role and all permissions they grant (403 otherwise).
   */
  async assertAssignableRoles(
    roleIds: string[],
    actor: AuthenticatedUser,
  ): Promise<Array<{ id: string; name: string; displayName: string }>> {
    if (roleIds.length === 0) {
      return [];
    }

    const roles = await this.dataSource
      .createQueryBuilder()
      .select([
        'r.id AS "id"',
        'r.name AS "name"',
        'r.display_name AS "displayName"',
      ])
      .from('roles', 'r')
      .where('r.id IN (:...roleIds)', { roleIds })
      .getRawMany<{ id: string; name: string; displayName: string }>();

    if (roles.length !== roleIds.length) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: this.i18n.translate('errors.validationFailed'),
        details: [
          {
            field: 'roleIds',
            message: this.i18n.translate('validation.invalidRoleIds'),
          },
        ],
      });
    }

    const assignsSuperAdmin = roles.some((role) => role.name === 'super_admin');
    if (assignsSuperAdmin && !actor.roles.includes('super_admin')) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.privilegeEscalation',
      });
    }

    const permissionsByRole = await this.loadPermissionsForRoles(roleIds);
    const actorPermSet = new Set(actor.permissions);

    for (const role of roles) {
      const rolePerms = permissionsByRole.get(role.id) ?? [];
      for (const perm of rolePerms) {
        if (!actorPermSet.has(perm.key)) {
          throw new ForbiddenException({
            code: ERROR_CODES.FORBIDDEN,
            message: 'i18n:errors.privilegeEscalation',
          });
        }
      }
    }

    return roles;
  }

  private async resolveAndAuthorizePermissions(
    permissionIds: string[],
    actor: AuthenticatedUser,
  ): Promise<PermissionItem[]> {
    if (permissionIds.length === 0) {
      return [];
    }

    const permissions = await this.dataSource
      .createQueryBuilder()
      .select([
        'p.id AS "id"',
        'p.key AS "key"',
        'p.module AS "module"',
        'p.description AS "description"',
      ])
      .from('permissions', 'p')
      .where('p.id IN (:...permissionIds)', { permissionIds })
      .orderBy('p.key', 'ASC')
      .getRawMany<PermissionItem>();

    if (permissions.length !== permissionIds.length) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: this.i18n.translate('errors.validationFailed'),
        details: [
          {
            field: 'permissionIds',
            message: this.i18n.translate('validation.invalidPermissionIds'),
          },
        ],
      });
    }

    const actorPermSet = new Set(actor.permissions);
    const hasAll = permissions.every((perm) => actorPermSet.has(perm.key));
    if (!hasAll) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.privilegeEscalation',
      });
    }

    return permissions;
  }

  private async insertRolePermissions(
    roleId: string,
    permissionIds: string[],
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    if (permissionIds.length === 0) {
      return;
    }

    await manager
      .createQueryBuilder()
      .insert()
      .into('role_permissions')
      .values(
        permissionIds.map((permissionId) => ({
          role_id: roleId,
          permission_id: permissionId,
          created_at: now,
        })),
      )
      .execute();
  }

  private async loadPermissionsForRoles(
    roleIds: string[],
    manager?: EntityManager,
  ): Promise<Map<string, PermissionItem[]>> {
    const map = new Map<string, PermissionItem[]>();
    if (roleIds.length === 0) {
      return map;
    }

    const executor = manager ?? this.dataSource.manager;
    const rows = await executor
      .createQueryBuilder()
      .select([
        'rp.role_id AS "roleId"',
        'p.id AS "id"',
        'p.key AS "key"',
        'p.module AS "module"',
        'p.description AS "description"',
      ])
      .from('role_permissions', 'rp')
      .innerJoin('permissions', 'p', 'p.id = rp.permission_id')
      .where('rp.role_id IN (:...roleIds)', { roleIds })
      .orderBy('p.module', 'ASC')
      .addOrderBy('p.key', 'ASC')
      .getRawMany<RawRolePermissionRow>();

    for (const row of rows) {
      const list = map.get(row.roleId) ?? [];
      list.push({
        id: row.id,
        key: row.key,
        module: row.module,
        description: row.description ?? null,
      });
      map.set(row.roleId, list);
    }

    return map;
  }
}
