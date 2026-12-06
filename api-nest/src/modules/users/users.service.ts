import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { I18nService } from '../../common/i18n/i18n.service.js';
import { toIsoOrNull, toIsoString } from '../../common/utils/date.util.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../common/utils/pagination.util.js';
import {
  assertPasswordMinLength,
  hashPassword,
} from '../../common/utils/password.util.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { buildLiberatedEmail } from '../../common/utils/soft-delete.util.js';
import {
  escapeLikePattern,
  runWithUniqueConflict,
} from '../../common/utils/sql.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import { AuditService } from '../audit/audit.service.js';
import { RefreshTokensService } from '../auth/refresh-tokens.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import { ConfigurationService } from '../configuration/configuration.service.js';
import { RolesService } from '../roles/roles.service.js';
import { StatusesService } from '../statuses/statuses.service.js';
import type { AssignUserRolesDto } from './dto/assign-user-roles.dto.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type {
  GetUsersQueryDto,
  UserSortField,
} from './dto/get-users-query.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';

export interface UserRoleSummary {
  id: string;
  name: string;
  displayName: string;
}

export interface UserItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  roles: UserRoleSummary[];
}

interface RawUserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  lastLoginAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

interface RawUserRoleRow extends UserRoleSummary {
  userId: string;
}

const USER_SORT_COLUMN_MAP: Record<UserSortField, string> = {
  createdAt: 'u.created_at',
  email: 'u.email',
  firstName: 'u.first_name',
  status: 's.code',
};

@Injectable()
export class UsersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly statusesService: StatusesService,
    private readonly rolesService: RolesService,
    private readonly refreshTokensService: RefreshTokensService,
    private readonly auditService: AuditService,
    @Optional()
    private readonly configurationService?: ConfigurationService,
    @Optional()
    private readonly i18n?: I18nService,
  ) {}

  async findAll(
    query: GetUsersQueryDto,
  ): Promise<{ data: UserItem[]; meta: PaginationMeta }> {
    const qb = this.dataSource
      .createQueryBuilder()
      .select([
        'u.id AS "id"',
        'u.email AS "email"',
        'u.first_name AS "firstName"',
        'u.last_name AS "lastName"',
        's.code AS "status"',
        'u.last_login_at AS "lastLoginAt"',
        'u.created_at AS "createdAt"',
        'u.updated_at AS "updatedAt"',
      ])
      .from('users', 'u')
      .innerJoin('statuses', 's', 's.id = u.status_id')
      .where('u.deleted_at IS NULL');

    if (query.search?.trim()) {
      const pattern = `%${escapeLikePattern(query.search.trim().toLowerCase())}%`;
      qb.andWhere(
        "(LOWER(u.email) LIKE :pattern ESCAPE '!' OR LOWER(u.first_name) LIKE :pattern ESCAPE '!' OR LOWER(u.last_name) LIKE :pattern ESCAPE '!')",
        { pattern },
      );
    }

    if (query.status?.trim()) {
      qb.andWhere('s.code = :status', { status: query.status.trim() });
    }

    if (query.roleId) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = :roleId)',
        { roleId: query.roleId },
      );
    }

    const totalRow = await qb
      .clone()
      .select('COUNT(u.id)', 'total')
      .getRawOne<{ total: string | number }>();
    const total = Number(totalRow?.total ?? 0);

    const sortColumn = USER_SORT_COLUMN_MAP[query.sortBy] ?? 'u.created_at';
    const sortDirection = query.sortOrder === 'asc' ? 'ASC' : 'DESC';

    const rows = await qb
      .orderBy(sortColumn, sortDirection)
      .addOrderBy('u.id', 'ASC')
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getRawMany<RawUserRow>();

    const rolesByUser = await this.loadRolesForUsers(rows.map((u) => u.id));

    return {
      data: rows.map((row) => ({
        id: row.id,
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
        status: row.status,
        lastLoginAt: toIsoOrNull(row.lastLoginAt),
        createdAt: toIsoString(row.createdAt),
        updatedAt: toIsoString(row.updatedAt),
        roles: rolesByUser.get(row.id) ?? [],
      })),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async findOne(id: string, manager?: EntityManager): Promise<UserItem> {
    const executor = manager ?? this.dataSource.manager;
    const row = await executor
      .createQueryBuilder()
      .select([
        'u.id AS "id"',
        'u.email AS "email"',
        'u.first_name AS "firstName"',
        'u.last_name AS "lastName"',
        's.code AS "status"',
        'u.last_login_at AS "lastLoginAt"',
        'u.created_at AS "createdAt"',
        'u.updated_at AS "updatedAt"',
      ])
      .from('users', 'u')
      .innerJoin('statuses', 's', 's.id = u.status_id')
      .where('u.id = :id AND u.deleted_at IS NULL', { id })
      .getRawOne<RawUserRow>();

    if (!row) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'i18n:errors.userNotFound',
      });
    }

    const rolesByUser = await this.loadRolesForUsers([row.id], executor);
    return {
      id: row.id,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      status: row.status,
      lastLoginAt: toIsoOrNull(row.lastLoginAt),
      createdAt: toIsoString(row.createdAt),
      updatedAt: toIsoString(row.updatedAt),
      roles: rolesByUser.get(row.id) ?? [],
    };
  }

  async create(
    dto: CreateUserDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<UserItem> {
    await assertPasswordMinLength(
      dto.password,
      'password',
      this.configurationService,
      this.i18n,
    );

    const email = dto.email.trim().toLowerCase();
    const existing = await this.dataSource
      .createQueryBuilder()
      .select('u.id', 'id')
      .from('users', 'u')
      .where('u.email = :email', { email })
      .getRawOne<{ id: string }>();

    if (existing) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.emailAlreadyExists',
      });
    }

    const status = await this.statusesService.resolveStatusId(
      'user',
      dto.status ?? 'active',
    );
    const roleIds = dto.roleIds ?? [];
    const assignedRoles = await this.rolesService.assertAssignableRoles(
      roleIds,
      actor,
    );

    const passwordHash = await hashPassword(dto.password);
    const userId = generateUuidV7();
    const now = new Date();

    await runWithUniqueConflict(
      () =>
        this.dataSource.transaction(async (manager) => {
          await manager
            .createQueryBuilder()
            .insert()
            .into('users')
            .values({
              id: userId,
              email,
              password_hash: passwordHash,
              first_name: dto.firstName.trim(),
              last_name: dto.lastName.trim(),
              status_id: status.id,
              token_version: 1,
              created_at: now,
              updated_at: now,
            })
            .execute();

          await this.insertUserRoles(userId, roleIds, now, manager);

          await this.auditService.record(
            {
              actorId: actor.id,
              action: 'USER_CREATED',
              resourceType: 'user',
              resourceId: userId,
              changes: {
                after: {
                  id: userId,
                  email,
                  firstName: dto.firstName.trim(),
                  lastName: dto.lastName.trim(),
                  status: status.code,
                  roles: assignedRoles.map((r) => r.name),
                },
              },
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              requestId: meta.requestId,
            },
            manager,
          );
        }),
      'i18n:errors.emailAlreadyExists',
    );

    return this.findOne(userId);
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<UserItem> {
    const before = await this.findOne(id);
    this.assertCanManageTargetUser(before, actor);

    if (dto.status !== undefined && id === actor.id) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.cannotChangeOwnStatus',
      });
    }

    let resolvedStatus: { id: string; code: string } | null = null;
    if (dto.status !== undefined) {
      resolvedStatus = await this.statusesService.resolveStatusId(
        'user',
        dto.status,
      );
    }

    const now = new Date();
    const nextFirstName = dto.firstName?.trim() ?? before.firstName;
    const nextLastName = dto.lastName?.trim() ?? before.lastName;
    const nextStatus = resolvedStatus?.code ?? before.status;
    const shouldRevokeSessions =
      resolvedStatus !== null &&
      (resolvedStatus.code === 'inactive' ||
        resolvedStatus.code === 'suspended');

    await this.dataSource.transaction(async (manager) => {
      const updateSet: Record<string, unknown> = {
        first_name: nextFirstName,
        last_name: nextLastName,
        updated_at: now,
      };
      if (resolvedStatus) {
        updateSet.status_id = resolvedStatus.id;
      }
      if (shouldRevokeSessions) {
        updateSet.token_version = () => 'token_version + 1';
      }

      await manager
        .createQueryBuilder()
        .update('users')
        .set(updateSet)
        .where('id = :id AND deleted_at IS NULL', { id })
        .execute();

      if (shouldRevokeSessions) {
        await this.refreshTokensService.revokeAllForUser(id, now, manager);
      }

      await this.auditService.record(
        {
          actorId: actor.id,
          action: 'USER_UPDATED',
          resourceType: 'user',
          resourceId: id,
          changes: {
            before: {
              firstName: before.firstName,
              lastName: before.lastName,
              status: before.status,
            },
            after: {
              firstName: nextFirstName,
              lastName: nextLastName,
              status: nextStatus,
            },
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    return this.findOne(id);
  }

  async assignRoles(
    id: string,
    dto: AssignUserRolesDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<UserItem> {
    const before = await this.findOne(id);
    this.assertCanManageTargetUser(before, actor);

    if (id === actor.id) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.cannotModifyOwnRoles',
      });
    }

    const assignedRoles = await this.rolesService.assertAssignableRoles(
      dto.roleIds,
      actor,
    );
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .delete()
        .from('user_roles')
        .where('user_id = :userId', { userId: id })
        .execute();

      await this.insertUserRoles(id, dto.roleIds, now, manager);

      await this.auditService.record(
        {
          actorId: actor.id,
          action: 'USER_ROLES_UPDATED',
          resourceType: 'user',
          resourceId: id,
          changes: {
            before: {
              roles: before.roles.map((r) => r.name),
            },
            after: {
              roles: assignedRoles.map((r) => r.name),
            },
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    return this.findOne(id);
  }

  async remove(
    id: string,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<{ success: true }> {
    const before = await this.findOne(id);
    this.assertCanManageTargetUser(before, actor);

    if (id === actor.id) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.cannotDeleteSelf',
      });
    }

    const now = new Date();
    const liberatedEmail = buildLiberatedEmail(before.email, now.getTime());

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update('users')
        .set({
          email: liberatedEmail,
          deleted_at: now,
          updated_at: now,
          token_version: () => 'token_version + 1',
        })
        .where('id = :id AND deleted_at IS NULL', { id })
        .execute();

      await this.refreshTokensService.revokeAllForUser(id, now, manager);

      await this.auditService.record(
        {
          actorId: actor.id,
          action: 'USER_DELETED',
          resourceType: 'user',
          resourceId: id,
          changes: {
            before: {
              id: before.id,
              email: before.email,
              firstName: before.firstName,
              lastName: before.lastName,
              status: before.status,
              roles: before.roles.map((r) => r.name),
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

  private assertCanManageTargetUser(
    target: UserItem,
    actor: AuthenticatedUser,
  ): void {
    const targetsSuperAdmin = target.roles.some(
      (role) => role.name === 'super_admin',
    );
    if (targetsSuperAdmin && !actor.roles.includes('super_admin')) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.superAdminProtected',
      });
    }
  }

  private async insertUserRoles(
    userId: string,
    roleIds: string[],
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    if (roleIds.length === 0) {
      return;
    }

    await manager
      .createQueryBuilder()
      .insert()
      .into('user_roles')
      .values(
        roleIds.map((roleId) => ({
          user_id: userId,
          role_id: roleId,
          created_at: now,
        })),
      )
      .execute();
  }

  private async loadRolesForUsers(
    userIds: string[],
    manager?: EntityManager,
  ): Promise<Map<string, UserRoleSummary[]>> {
    const map = new Map<string, UserRoleSummary[]>();
    if (userIds.length === 0) {
      return map;
    }

    const executor = manager ?? this.dataSource.manager;
    const rows = await executor
      .createQueryBuilder()
      .select([
        'ur.user_id AS "userId"',
        'r.id AS "id"',
        'r.name AS "name"',
        'r.display_name AS "displayName"',
      ])
      .from('user_roles', 'ur')
      .innerJoin('roles', 'r', 'r.id = ur.role_id')
      .where('ur.user_id IN (:...userIds)', { userIds })
      .orderBy('r.name', 'ASC')
      .getRawMany<RawUserRoleRow>();

    for (const row of rows) {
      const list = map.get(row.userId) ?? [];
      list.push({
        id: row.id,
        name: row.name,
        displayName: row.displayName,
      });
      map.set(row.userId, list);
    }

    return map;
  }
}
