import {
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { I18nService } from '../../common/i18n/i18n.service.js';
import {
  parseBoundaryDate,
  toIsoString,
} from '../../common/utils/date.util.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../common/utils/pagination.util.js';
import { escapeLikePattern } from '../../common/utils/sql.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import type { GetAuditLogsQueryDto } from './dto/get-audit-logs-query.dto.js';

const SENSITIVE_KEY_PATTERN =
  /^(password|passwordhash|password_hash|currentpassword|current_password|newpassword|new_password|accesstoken|access_token|refreshtoken|refresh_token|secret|jwt_secret)$/i;

export interface RecordAuditInput {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  changes?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface AuditActorSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export interface AuditLogItem {
  id: string;
  actorId: string | null;
  actor: AuditActorSummary | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  changes: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
}

interface RawAuditLogRow {
  id: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  changes: unknown;
  metadata: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: Date | string;
  actorUserId: string | null;
  actorEmail: string | null;
  actorFirstName: string | null;
  actorLastName: string | null;
}

/** Recursively redacts sensitive keys from audit JSON payloads. */
export function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditValue(item));
  }

  if (value !== null && typeof value === 'object') {
    if (value instanceof Date) {
      return value.toISOString();
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = redactAuditValue(entry);
      }
    }
    return sanitized;
  }

  return value;
}

function parseAuditJson(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function mapAuditRow(row: RawAuditLogRow): AuditLogItem {
  return {
    id: row.id,
    actorId: row.actorId ?? null,
    actor:
      row.actorUserId &&
      row.actorEmail &&
      row.actorFirstName &&
      row.actorLastName
        ? {
            id: row.actorUserId,
            email: row.actorEmail,
            firstName: row.actorFirstName,
            lastName: row.actorLastName,
          }
        : null,
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId ?? null,
    changes: parseAuditJson(row.changes),
    metadata: parseAuditJson(row.metadata),
    ipAddress: row.ipAddress ?? null,
    userAgent: row.userAgent ?? null,
    requestId: row.requestId ?? null,
    createdAt: toIsoString(row.createdAt),
  };
}

@Injectable()
export class AuditService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly i18n?: I18nService,
  ) {}

  async record(
    input: RecordAuditInput,
    manager?: EntityManager,
  ): Promise<string> {
    const executor = manager ?? this.dataSource.manager;
    const id = generateUuidV7();

    const sanitizedChanges = input.changes
      ? JSON.stringify(redactAuditValue(input.changes))
      : null;
    const sanitizedMetadata = input.metadata
      ? JSON.stringify(redactAuditValue(input.metadata))
      : null;

    await executor
      .createQueryBuilder()
      .insert()
      .into('audit_logs')
      .values({
        id,
        actor_id: input.actorId ?? null,
        action: input.action,
        resource_type: input.resourceType,
        resource_id: input.resourceId ?? null,
        changes: sanitizedChanges,
        metadata: sanitizedMetadata,
        ip_address: input.ipAddress ? input.ipAddress.slice(0, 45) : null,
        user_agent: input.userAgent ? input.userAgent.slice(0, 512) : null,
        request_id: input.requestId ?? null,
        created_at: new Date(),
      })
      .execute();

    return id;
  }

  async findAll(
    query: GetAuditLogsQueryDto,
  ): Promise<{ data: AuditLogItem[]; meta: PaginationMeta }> {
    const needsTimeZone =
      (query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from.trim())) ||
      (query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to.trim()));
    const timeZone = needsTimeZone ? await this.getConfiguredTimeZone() : 'UTC';
    const fromDate = query.from
      ? parseBoundaryDate(query.from, 'start', timeZone)
      : null;
    const toDate = query.to
      ? parseBoundaryDate(query.to, 'end', timeZone)
      : null;

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message:
          this.i18n?.translate('errors.validationFailed') ??
          'The given data was invalid.',
        details: [
          {
            field: 'to',
            message:
              this.i18n?.translate('validation.invalidDateRange') ??
              'to must be greater than or equal to from',
          },
        ],
      });
    }

    const qb = this.buildBaseQuery(this.dataSource.manager);

    if (query.actorId) {
      qb.andWhere('al.actor_id = :actorId', { actorId: query.actorId });
    }
    if (query.action?.trim()) {
      qb.andWhere('al.action = :action', { action: query.action.trim() });
    }
    if (query.resourceType?.trim()) {
      qb.andWhere('al.resource_type = :resourceType', {
        resourceType: query.resourceType.trim(),
      });
    }
    if (query.resourceId?.trim()) {
      qb.andWhere('al.resource_id = :resourceId', {
        resourceId: query.resourceId.trim(),
      });
    }
    if (fromDate) {
      qb.andWhere('al.created_at >= :fromDate', { fromDate });
    }
    if (toDate) {
      qb.andWhere('al.created_at <= :toDate', { toDate });
    }
    if (query.search?.trim()) {
      const pattern = `%${escapeLikePattern(query.search.trim().toLowerCase())}%`;
      qb.andWhere(
        "(LOWER(al.action) LIKE :pattern ESCAPE '!' OR LOWER(al.resource_type) LIKE :pattern ESCAPE '!' OR LOWER(COALESCE(al.resource_id, '')) LIKE :pattern ESCAPE '!' OR LOWER(COALESCE(u.email, '')) LIKE :pattern ESCAPE '!')",
        { pattern },
      );
    }

    const totalRow = await qb
      .clone()
      .select('COUNT(al.id)', 'total')
      .getRawOne<{ total: string | number }>();
    const total = Number(totalRow?.total ?? 0);

    const sortDirection = query.sortOrder === 'asc' ? 'ASC' : 'DESC';
    const rows = await qb
      .orderBy('al.created_at', sortDirection)
      .addOrderBy('al.id', 'ASC')
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getRawMany<RawAuditLogRow>();

    return {
      data: rows.map(mapAuditRow),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async findOne(id: string): Promise<AuditLogItem> {
    const row = await this.buildBaseQuery(this.dataSource.manager)
      .where('al.id = :id', { id })
      .getRawOne<RawAuditLogRow>();

    if (!row) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'i18n:errors.auditLogNotFound',
      });
    }

    return mapAuditRow(row);
  }

  private buildBaseQuery(executor: EntityManager) {
    return executor
      .createQueryBuilder()
      .select([
        'al.id AS "id"',
        'al.actor_id AS "actorId"',
        'al.action AS "action"',
        'al.resource_type AS "resourceType"',
        'al.resource_id AS "resourceId"',
        'al.changes AS "changes"',
        'al.metadata AS "metadata"',
        'al.ip_address AS "ipAddress"',
        'al.user_agent AS "userAgent"',
        'al.request_id AS "requestId"',
        'al.created_at AS "createdAt"',
        'u.id AS "actorUserId"',
        'u.email AS "actorEmail"',
        'u.first_name AS "actorFirstName"',
        'u.last_name AS "actorLastName"',
      ])
      .from('audit_logs', 'al')
      .leftJoin('users', 'u', 'u.id = al.actor_id AND u.deleted_at IS NULL')
      .where('1 = 1');
  }

  private async getConfiguredTimeZone(): Promise<string> {
    try {
      const row = await this.dataSource
        .createQueryBuilder()
        .select('c.value', 'value')
        .from('configurations', 'c')
        .where('c.key = :key', { key: 'general.timezone' })
        .getRawOne<{ value: string | null }>();
      return row?.value && row.value.trim() !== '' ? row.value.trim() : 'UTC';
    } catch {
      return 'UTC';
    }
  }
}
