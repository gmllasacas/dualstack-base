import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { toIsoString } from '../../common/utils/date.util.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../common/utils/pagination.util.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { buildLiberatedEmail } from '../../common/utils/soft-delete.util.js';
import {
  escapeLikePattern,
  runWithUniqueConflict,
} from '../../common/utils/sql.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import { StatusesService } from '../statuses/statuses.service.js';
import type { CreateClientDto } from './dto/create-client.dto.js';
import type {
  ClientSortField,
  GetClientsQueryDto,
} from './dto/get-clients-query.dto.js';
import type { UpdateClientDto } from './dto/update-client.dto.js';

export interface ClientCreatorSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export interface ClientItem {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  status: string;
  notes: string | null;
  createdBy: ClientCreatorSummary | null;
  createdAt: string;
  updatedAt: string;
}

interface RawClientRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  status: string;
  notes: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  creatorId: string | null;
  creatorEmail: string | null;
  creatorFirstName: string | null;
  creatorLastName: string | null;
}

const CLIENT_SORT_COLUMN_MAP: Record<ClientSortField, string> = {
  createdAt: 'c.created_at',
  name: 'c.name',
  email: 'c.email',
  company: 'c.company',
  status: 's.code',
};

function normalizeNullableText(
  next: string | null | undefined,
  fallback: string | null,
): string | null {
  if (next === undefined) {
    return fallback;
  }
  if (next === null) {
    return null;
  }
  const trimmed = next.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapClientRow(row: RawClientRow): ClientItem {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? null,
    company: row.company ?? null,
    status: row.status,
    notes: row.notes ?? null,
    createdBy:
      row.creatorId &&
      row.creatorEmail &&
      row.creatorFirstName &&
      row.creatorLastName
        ? {
            id: row.creatorId,
            email: row.creatorEmail,
            firstName: row.creatorFirstName,
            lastName: row.creatorLastName,
          }
        : null,
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
  };
}

@Injectable()
export class ClientsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly statusesService: StatusesService,
    private readonly auditService: AuditService,
  ) {}

  async findAll(
    query: GetClientsQueryDto,
  ): Promise<{ data: ClientItem[]; meta: PaginationMeta }> {
    const qb = this.buildBaseQuery(this.dataSource.manager);

    if (query.search?.trim()) {
      const pattern = `%${escapeLikePattern(query.search.trim().toLowerCase())}%`;
      qb.andWhere(
        "(LOWER(c.name) LIKE :pattern ESCAPE '!' OR LOWER(c.email) LIKE :pattern ESCAPE '!' OR LOWER(COALESCE(c.company, '')) LIKE :pattern ESCAPE '!')",
        { pattern },
      );
    }

    if (query.status?.trim()) {
      qb.andWhere('s.code = :status', { status: query.status.trim() });
    }

    const totalRow = await qb
      .clone()
      .select('COUNT(c.id)', 'total')
      .getRawOne<{ total: string | number }>();
    const total = Number(totalRow?.total ?? 0);

    const sortColumn = CLIENT_SORT_COLUMN_MAP[query.sortBy] ?? 'c.created_at';
    const sortDirection = query.sortOrder === 'asc' ? 'ASC' : 'DESC';

    const rows = await qb
      .orderBy(sortColumn, sortDirection)
      .addOrderBy('c.id', 'ASC')
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getRawMany<RawClientRow>();

    return {
      data: rows.map(mapClientRow),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async findOne(id: string, manager?: EntityManager): Promise<ClientItem> {
    const executor = manager ?? this.dataSource.manager;
    const row = await this.buildBaseQuery(executor)
      .andWhere('c.id = :id', { id })
      .getRawOne<RawClientRow>();

    if (!row) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'i18n:errors.clientNotFound',
      });
    }

    return mapClientRow(row);
  }

  async create(
    dto: CreateClientDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ClientItem> {
    const email = dto.email.trim().toLowerCase();
    await this.assertUniqueEmail(email);

    const status = await this.statusesService.resolveStatusId(
      'client',
      dto.status ?? 'active',
    );

    const clientId = generateUuidV7();
    const now = new Date();
    const name = dto.name.trim();
    const phone = normalizeNullableText(dto.phone, null);
    const company = normalizeNullableText(dto.company, null);
    const notes = normalizeNullableText(dto.notes, null);

    await runWithUniqueConflict(
      () =>
        this.dataSource.transaction(async (manager) => {
          await manager
            .createQueryBuilder()
            .insert()
            .into('clients')
            .values({
              id: clientId,
              name,
              email,
              phone,
              company,
              status_id: status.id,
              notes,
              created_by: actor.id,
              created_at: now,
              updated_at: now,
            })
            .execute();

          await this.auditService.record(
            {
              actorId: actor.id,
              action: 'CLIENT_CREATED',
              resourceType: 'client',
              resourceId: clientId,
              changes: {
                after: {
                  id: clientId,
                  name,
                  email,
                  phone,
                  company,
                  status: status.code,
                  notes,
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

    return this.findOne(clientId);
  }

  async update(
    id: string,
    dto: UpdateClientDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ClientItem> {
    const before = await this.findOne(id);

    const nextEmail =
      dto.email !== undefined ? dto.email.trim().toLowerCase() : before.email;
    if (nextEmail !== before.email) {
      await this.assertUniqueEmail(nextEmail, id);
    }

    let resolvedStatus: { id: string; code: string } | null = null;
    if (dto.status !== undefined) {
      resolvedStatus = await this.statusesService.resolveStatusId(
        'client',
        dto.status,
      );
    }

    const now = new Date();
    const nextName = dto.name?.trim() ?? before.name;
    const nextPhone = normalizeNullableText(dto.phone, before.phone);
    const nextCompany = normalizeNullableText(dto.company, before.company);
    const nextNotes = normalizeNullableText(dto.notes, before.notes);
    const nextStatus = resolvedStatus?.code ?? before.status;

    await runWithUniqueConflict(
      () =>
        this.dataSource.transaction(async (manager) => {
          const updateSet: Record<string, unknown> = {
            name: nextName,
            email: nextEmail,
            phone: nextPhone,
            company: nextCompany,
            notes: nextNotes,
            updated_at: now,
          };
          if (resolvedStatus) {
            updateSet.status_id = resolvedStatus.id;
          }

          await manager
            .createQueryBuilder()
            .update('clients')
            .set(updateSet)
            .where('id = :id AND deleted_at IS NULL', { id })
            .execute();

          await this.auditService.record(
            {
              actorId: actor.id,
              action: 'CLIENT_UPDATED',
              resourceType: 'client',
              resourceId: id,
              changes: {
                before: {
                  name: before.name,
                  email: before.email,
                  phone: before.phone,
                  company: before.company,
                  status: before.status,
                  notes: before.notes,
                },
                after: {
                  name: nextName,
                  email: nextEmail,
                  phone: nextPhone,
                  company: nextCompany,
                  status: nextStatus,
                  notes: nextNotes,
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

    return this.findOne(id);
  }

  async remove(
    id: string,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<{ success: true }> {
    const before = await this.findOne(id);
    const now = new Date();
    const liberatedEmail = buildLiberatedEmail(before.email, now.getTime());

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update('clients')
        .set({
          email: liberatedEmail,
          deleted_at: now,
          updated_at: now,
        })
        .where('id = :id AND deleted_at IS NULL', { id })
        .execute();

      await this.auditService.record(
        {
          actorId: actor.id,
          action: 'CLIENT_DELETED',
          resourceType: 'client',
          resourceId: id,
          changes: {
            before: {
              id: before.id,
              name: before.name,
              email: before.email,
              phone: before.phone,
              company: before.company,
              status: before.status,
              notes: before.notes,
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

  private buildBaseQuery(executor: EntityManager) {
    return executor
      .createQueryBuilder()
      .select([
        'c.id AS "id"',
        'c.name AS "name"',
        'c.email AS "email"',
        'c.phone AS "phone"',
        'c.company AS "company"',
        's.code AS "status"',
        'c.notes AS "notes"',
        'c.created_at AS "createdAt"',
        'c.updated_at AS "updatedAt"',
        'u.id AS "creatorId"',
        'u.email AS "creatorEmail"',
        'u.first_name AS "creatorFirstName"',
        'u.last_name AS "creatorLastName"',
      ])
      .from('clients', 'c')
      .innerJoin('statuses', 's', 's.id = c.status_id')
      .leftJoin('users', 'u', 'u.id = c.created_by AND u.deleted_at IS NULL')
      .where('c.deleted_at IS NULL');
  }

  private async assertUniqueEmail(
    email: string,
    excludeId?: string,
  ): Promise<void> {
    const query = this.dataSource
      .createQueryBuilder()
      .select('c.id', 'id')
      .from('clients', 'c')
      .where('c.email = :email', { email });

    if (excludeId) {
      query.andWhere('c.id != :excludeId', { excludeId });
    }

    const existing = await query.getRawOne<{ id: string }>();
    if (existing) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.emailAlreadyExists',
      });
    }
  }
}
