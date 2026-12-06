import * as fs from 'node:fs';
import * as path from 'node:path';
import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  StreamableFile,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import type { DataSource, EntityManager } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { I18nService } from '../../common/i18n/i18n.service.js';
import {
  parseBoundaryDate,
  toIsoOrNull,
  toIsoString,
} from '../../common/utils/date.util.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../common/utils/pagination.util.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import { ConfigurationService } from '../configuration/configuration.service.js';
import { StatusesService } from '../statuses/statuses.service.js';
import type {
  CreateReportExportDto,
  ReportExportFiltersDto,
} from './dto/create-report-export.dto.js';
import type { GetReportExportsQueryDto } from './dto/get-report-exports-query.dto.js';
import type { GetReportsSummaryQueryDto } from './dto/get-reports-summary-query.dto.js';
import {
  REPORT_EXPORT_JOB,
  REPORT_EXPORTS_QUEUE,
  type ReportExportFormat,
  type ReportExportJobPayload,
  type ReportExportType,
} from './reports.constants.js';

const MS_PER_DAY = 86_400_000;
const DEFAULT_SUMMARY_DAYS = 30;
const EXPORT_CHUNK_SIZE = 500;

export interface ReportsSummary {
  range: {
    from: string;
    to: string;
  };
  users: {
    total: number;
    active: number;
    inactive: number;
    suspended: number;
  };
  audit: {
    totalEvents: number;
    byAction: Array<{ action: string; count: number }>;
    byDay: Array<{ date: string; count: number }>;
  };
}

export interface ReportExportItem {
  id: string;
  type: ReportExportType;
  format: ReportExportFormat;
  filters: Record<string, unknown> | null;
  status: string;
  fileName: string | null;
  errorMessage: string | null;
  requestedBy: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface RawReportExportRow {
  id: string;
  type: ReportExportType;
  format: ReportExportFormat;
  filters: unknown;
  status: string;
  filePath: string | null;
  fileName: string | null;
  errorMessage: string | null;
  requestedBy: string;
  completedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface ExportDownloadPayload {
  file: StreamableFile;
  contentType: string;
  fileName: string;
}

function parseJsonObject(value: unknown): Record<string, unknown> | null {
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

function mapExportRow(row: RawReportExportRow): ReportExportItem {
  return {
    id: row.id,
    type: row.type,
    format: row.format,
    filters: parseJsonObject(row.filters),
    status: row.status,
    fileName: row.fileName ?? null,
    errorMessage: row.errorMessage ?? null,
    requestedBy: row.requestedBy,
    completedAt: toIsoOrNull(row.completedAt),
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
  };
}

function contentTypeForFormat(format: ReportExportFormat): string {
  if (format === 'csv') {
    return 'text/csv; charset=utf-8';
  }
  if (format === 'xlsx') {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  return 'application/pdf';
}

@Injectable()
export class ReportsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly configService: ConfigService<AppEnv, true>,
    private readonly statusesService: StatusesService,
    private readonly auditService: AuditService,
    private readonly i18n: I18nService,
    @InjectQueue(REPORT_EXPORTS_QUEUE)
    private readonly exportsQueue: Queue<ReportExportJobPayload>,
    @Optional()
    private readonly configurationService?: ConfigurationService,
  ) {}

  async getSummary(query: GetReportsSummaryQueryDto): Promise<ReportsSummary> {
    const { fromDate, toDate } = await this.resolveValidatedRange(
      query.from,
      query.to,
      true,
    );

    const statusRows = await this.dataSource
      .createQueryBuilder()
      .select(['s.code AS "code"', 'COUNT(u.id) AS "count"'])
      .from('users', 'u')
      .innerJoin('statuses', 's', 's.id = u.status_id')
      .where('u.deleted_at IS NULL')
      .groupBy('s.code')
      .getRawMany<{ code: string; count: string | number }>();

    const userCounts = { total: 0, active: 0, inactive: 0, suspended: 0 };
    for (const row of statusRows) {
      const count = Number(row.count);
      userCounts.total += count;
      if (row.code === 'active') {
        userCounts.active = count;
      } else if (row.code === 'inactive') {
        userCounts.inactive = count;
      } else if (row.code === 'suspended') {
        userCounts.suspended = count;
      }
    }

    const byActionRows = await this.dataSource
      .createQueryBuilder()
      .select(['al.action AS "action"', 'COUNT(al.id) AS "count"'])
      .from('audit_logs', 'al')
      .where('al.created_at >= :fromDate AND al.created_at <= :toDate', {
        fromDate,
        toDate,
      })
      .groupBy('al.action')
      .orderBy('COUNT(al.id)', 'DESC')
      .addOrderBy('al.action', 'ASC')
      .getRawMany<{ action: string; count: string | number }>();

    const isMysql = this.dataSource.options.type === 'mysql';
    const dayExpr = isMysql
      ? "DATE_FORMAT(al.created_at, '%Y-%m-%d')"
      : "TO_CHAR(al.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')";

    const byDayRows = await this.dataSource
      .createQueryBuilder()
      .select([`${dayExpr} AS "date"`, 'COUNT(al.id) AS "count"'])
      .from('audit_logs', 'al')
      .where('al.created_at >= :fromDate AND al.created_at <= :toDate', {
        fromDate,
        toDate,
      })
      .groupBy(dayExpr)
      .orderBy(dayExpr, 'ASC')
      .getRawMany<{ date: string; count: string | number }>();

    const byAction = byActionRows.map((row) => ({
      action: row.action,
      count: Number(row.count),
    }));
    const byDay = byDayRows.map((row) => ({
      date: row.date,
      count: Number(row.count),
    }));
    const totalEvents = byAction.reduce((sum, item) => sum + item.count, 0);

    return {
      range: {
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      },
      users: userCounts,
      audit: {
        totalEvents,
        byAction,
        byDay,
      },
    };
  }

  async listExports(
    query: GetReportExportsQueryDto,
    actor: AuthenticatedUser,
  ): Promise<{ data: ReportExportItem[]; meta: PaginationMeta }> {
    const qb = this.buildBaseExportQuery(this.dataSource.manager).where(
      're.requested_by = :actorId',
      { actorId: actor.id },
    );

    if (query.type) {
      qb.andWhere('re.type = :type', { type: query.type });
    }
    if (query.status?.trim()) {
      qb.andWhere('s.code = :status', { status: query.status.trim() });
    }

    const totalRow = await qb
      .clone()
      .select('COUNT(re.id)', 'total')
      .getRawOne<{ total: string | number }>();
    const total = Number(totalRow?.total ?? 0);

    const sortDirection = query.sortOrder === 'asc' ? 'ASC' : 'DESC';
    const rows = await qb
      .orderBy('re.created_at', sortDirection)
      .addOrderBy('re.id', 'ASC')
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getRawMany<RawReportExportRow>();

    return {
      data: rows.map(mapExportRow),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async findOneExport(
    id: string,
    actor: AuthenticatedUser,
  ): Promise<ReportExportItem> {
    const row = await this.findRawExportForUser(id, actor.id);
    return mapExportRow(row);
  }

  async createExport(
    dto: CreateReportExportDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ReportExportItem> {
    const requiredPermission =
      dto.type === 'users_summary' ? 'users:read' : 'audit:read';
    if (!actor.permissions.includes(requiredPermission)) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.forbidden',
      });
    }

    const filters = dto.filters ?? {};
    if (filters.from || filters.to) {
      await this.resolveValidatedRange(filters.from, filters.to, false);
    }

    const pendingStatus = await this.statusesService.resolveStatusId(
      'report_export',
      'pending',
    );
    const exportId = generateUuidV7();
    const now = new Date();
    const serializedFilters =
      dto.filters && Object.keys(dto.filters).length > 0
        ? JSON.stringify(dto.filters)
        : null;

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .insert()
        .into('report_exports')
        .values({
          id: exportId,
          type: dto.type,
          format: dto.format,
          filters: serializedFilters,
          status_id: pendingStatus.id,
          file_path: null,
          file_name: null,
          error_message: null,
          requested_by: actor.id,
          completed_at: null,
          created_at: now,
          updated_at: now,
        })
        .execute();

      await this.auditService.record(
        {
          actorId: actor.id,
          action: 'REPORT_EXPORT_REQUESTED',
          resourceType: 'report_export',
          resourceId: exportId,
          changes: {
            after: {
              id: exportId,
              type: dto.type,
              format: dto.format,
              filters: dto.filters ?? null,
              status: pendingStatus.code,
            },
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    await this.exportsQueue.add(
      REPORT_EXPORT_JOB,
      { exportId },
      {
        jobId: exportId,
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );

    return this.findOneExport(exportId, actor);
  }

  async prepareDownload(
    id: string,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ExportDownloadPayload> {
    const row = await this.findRawExportForUser(id, actor.id);

    if (row.status !== 'completed' || !row.filePath || !row.fileName) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'i18n:errors.exportNotCompleted',
      });
    }

    const configuredRoot = path.resolve(
      this.configService.get('STORAGE_EXPORT_PATH', { infer: true }),
    );
    let exportRoot: string;
    let resolvedFile: string;
    try {
      exportRoot = fs.realpathSync(configuredRoot);
      const candidate = path.resolve(exportRoot, row.filePath);
      resolvedFile = fs.realpathSync(candidate);
    } catch {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'i18n:errors.exportFileMissing',
      });
    }

    const relative = path.relative(exportRoot, resolvedFile);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.forbidden',
      });
    }

    const stat = fs.statSync(resolvedFile);
    if (!stat.isFile()) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'i18n:errors.exportFileMissing',
      });
    }

    await this.auditService.record({
      actorId: actor.id,
      action: 'REPORT_EXPORT_DOWNLOADED',
      resourceType: 'report_export',
      resourceId: id,
      metadata: {
        format: row.format,
        fileName: row.fileName,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const safeFileName = path.basename(row.fileName).replace(/["\r\n]/g, '_');
    return {
      file: new StreamableFile(fs.createReadStream(resolvedFile)),
      contentType: contentTypeForFormat(row.format),
      fileName: safeFileName,
    };
  }

  /** Used by BullMQ processor to fetch raw job specification without user filtering. */
  async findExportForProcessing(id: string): Promise<{
    id: string;
    type: ReportExportType;
    format: ReportExportFormat;
    filters: ReportExportFiltersDto | null;
  } | null> {
    const row = await this.dataSource
      .createQueryBuilder()
      .select([
        're.id AS "id"',
        're.type AS "type"',
        're.format AS "format"',
        're.filters AS "filters"',
      ])
      .from('report_exports', 're')
      .where('re.id = :id', { id })
      .getRawOne<{
        id: string;
        type: ReportExportType;
        format: ReportExportFormat;
        filters: unknown;
      }>();

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      type: row.type,
      format: row.format,
      filters: parseJsonObject(row.filters) as ReportExportFiltersDto | null,
    };
  }

  async markExportProcessing(id: string): Promise<void> {
    const processingStatus = await this.statusesService.resolveStatusId(
      'report_export',
      'processing',
    );
    await this.dataSource
      .createQueryBuilder()
      .update('report_exports')
      .set({
        status_id: processingStatus.id,
        updated_at: new Date(),
      })
      .where('id = :id', { id })
      .execute();
  }

  async markExportCompleted(
    id: string,
    filePath: string,
    fileName: string,
  ): Promise<void> {
    const completedStatus = await this.statusesService.resolveStatusId(
      'report_export',
      'completed',
    );
    const now = new Date();
    await this.dataSource
      .createQueryBuilder()
      .update('report_exports')
      .set({
        status_id: completedStatus.id,
        file_path: filePath,
        file_name: fileName,
        error_message: null,
        completed_at: now,
        updated_at: now,
      })
      .where('id = :id', { id })
      .execute();
  }

  async markExportFailed(id: string, errorMessage: string): Promise<void> {
    const failedStatus = await this.statusesService.resolveStatusId(
      'report_export',
      'failed',
    );
    await this.dataSource
      .createQueryBuilder()
      .update('report_exports')
      .set({
        status_id: failedStatus.id,
        error_message: errorMessage.slice(0, 1000),
        updated_at: new Date(),
      })
      .where('id = :id', { id })
      .execute();
  }

  async *streamRowsForExport(
    type: ReportExportType,
    filters: ReportExportFiltersDto | null,
  ): AsyncGenerator<unknown[][]> {
    const maxRows = this.configurationService
      ? await this.configurationService.getNumber('reports.max_rows', 50000)
      : 50000;
    let fetched = 0;
    let cursorId: string | null = null;

    while (fetched < maxRows) {
      const limit = Math.min(EXPORT_CHUNK_SIZE, maxRows - fetched);
      const batch: { rows: unknown[][]; nextCursor: string | null } =
        type === 'users_summary'
          ? await this.fetchUsersBatch(filters, cursorId, limit)
          : await this.fetchAuditBatch(filters, cursorId, limit);

      if (batch.rows.length === 0) {
        break;
      }

      fetched += batch.rows.length;
      cursorId = batch.nextCursor;
      yield batch.rows;

      if (batch.rows.length < limit) {
        break;
      }
    }
  }

  async resolveValidatedRange(
    from: string | undefined,
    to: string | undefined,
    defaultToTrailingWindow: boolean,
  ): Promise<{ fromDate: Date; toDate: Date }> {
    const maxDays = this.configurationService
      ? await this.configurationService.getNumber('reports.max_days', 90)
      : 90;
    const timeZone = this.configurationService
      ? ((await this.configurationService.getValue('general.timezone', 'UTC')) ??
        'UTC')
      : 'UTC';
    const fallbackDays = Math.min(DEFAULT_SUMMARY_DAYS, maxDays);

    let fromDate: Date;
    let toDate: Date;

    if (!from && !to && defaultToTrailingWindow) {
      toDate = new Date();
      fromDate = new Date(toDate.getTime() - fallbackDays * MS_PER_DAY);
    } else {
      toDate = to ? parseBoundaryDate(to, 'end', timeZone) : new Date();
      fromDate = from
        ? parseBoundaryDate(from, 'start', timeZone)
        : new Date(toDate.getTime() - fallbackDays * MS_PER_DAY);
    }

    if (fromDate.getTime() > toDate.getTime()) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: this.i18n.translate('errors.validationFailed'),
        details: [
          {
            field: 'to',
            message: this.i18n.translate('validation.invalidDateRange'),
          },
        ],
      });
    }

    const rangeDays = (toDate.getTime() - fromDate.getTime()) / MS_PER_DAY;
    if (rangeDays > maxDays) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: this.i18n.translate('errors.validationFailed'),
        details: [
          {
            field: 'to',
            message: this.i18n.translate('validation.reportMaxDaysExceeded', {
              maxDays,
            }),
          },
        ],
      });
    }

    return { fromDate, toDate };
  }

  private async fetchUsersBatch(
    filters: ReportExportFiltersDto | null,
    cursorId: string | null,
    limit: number,
  ): Promise<{ rows: unknown[][]; nextCursor: string | null }> {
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
      ])
      .from('users', 'u')
      .innerJoin('statuses', 's', 's.id = u.status_id')
      .where('u.deleted_at IS NULL');

    if (cursorId) {
      qb.andWhere('u.id < :cursorId', { cursorId });
    }
    if (filters?.status?.trim()) {
      qb.andWhere('s.code = :status', { status: filters.status.trim() });
    }
    if (filters?.from) {
      qb.andWhere('u.created_at >= :fromDate', {
        fromDate: parseBoundaryDate(filters.from, 'start'),
      });
    }
    if (filters?.to) {
      qb.andWhere('u.created_at <= :toDate', {
        toDate: parseBoundaryDate(filters.to, 'end'),
      });
    }

    const rows = await qb
      .orderBy('u.id', 'DESC')
      .limit(limit)
      .getRawMany<{
        id: string;
        email: string;
        firstName: string;
        lastName: string;
        status: string;
        lastLoginAt: Date | string | null;
        createdAt: Date | string;
      }>();

    if (rows.length === 0) {
      return { rows: [], nextCursor: null };
    }

    const userIds = rows.map((r) => r.id);
    const roleRows = await this.dataSource
      .createQueryBuilder()
      .select(['ur.user_id AS "userId"', 'r.name AS "name"'])
      .from('user_roles', 'ur')
      .innerJoin('roles', 'r', 'r.id = ur.role_id')
      .where('ur.user_id IN (:...userIds)', { userIds })
      .orderBy('r.name', 'ASC')
      .getRawMany<{ userId: string; name: string }>();

    const rolesByUser = new Map<string, string[]>();
    for (const rr of roleRows) {
      const list = rolesByUser.get(rr.userId) ?? [];
      list.push(rr.name);
      rolesByUser.set(rr.userId, list);
    }

    return {
      rows: rows.map((row) => [
        row.id,
        row.email,
        row.firstName,
        row.lastName,
        row.status,
        (rolesByUser.get(row.id) ?? []).join(', '),
        toIsoOrNull(row.lastLoginAt) ?? '',
        toIsoString(row.createdAt),
      ]),
      nextCursor: rows[rows.length - 1]!.id,
    };
  }

  private async fetchAuditBatch(
    filters: ReportExportFiltersDto | null,
    cursorId: string | null,
    limit: number,
  ): Promise<{ rows: unknown[][]; nextCursor: string | null }> {
    const qb = this.dataSource
      .createQueryBuilder()
      .select([
        'al.id AS "id"',
        'al.action AS "action"',
        'al.resource_type AS "resourceType"',
        'al.resource_id AS "resourceId"',
        'u.email AS "actorEmail"',
        'al.ip_address AS "ipAddress"',
        'al.request_id AS "requestId"',
        'al.created_at AS "createdAt"',
      ])
      .from('audit_logs', 'al')
      .leftJoin('users', 'u', 'u.id = al.actor_id AND u.deleted_at IS NULL')
      .where('1 = 1');

    if (cursorId) {
      qb.andWhere('al.id < :cursorId', { cursorId });
    }
    if (filters?.actorId) {
      qb.andWhere('al.actor_id = :actorId', { actorId: filters.actorId });
    }
    if (filters?.action?.trim()) {
      qb.andWhere('al.action = :action', { action: filters.action.trim() });
    }
    if (filters?.resourceType?.trim()) {
      qb.andWhere('al.resource_type = :resourceType', {
        resourceType: filters.resourceType.trim(),
      });
    }
    if (filters?.from) {
      qb.andWhere('al.created_at >= :fromDate', {
        fromDate: parseBoundaryDate(filters.from, 'start'),
      });
    }
    if (filters?.to) {
      qb.andWhere('al.created_at <= :toDate', {
        toDate: parseBoundaryDate(filters.to, 'end'),
      });
    }

    const rows = await qb
      .orderBy('al.id', 'DESC')
      .limit(limit)
      .getRawMany<{
        id: string;
        action: string;
        resourceType: string;
        resourceId: string | null;
        actorEmail: string | null;
        ipAddress: string | null;
        requestId: string | null;
        createdAt: Date | string;
      }>();

    if (rows.length === 0) {
      return { rows: [], nextCursor: null };
    }

    return {
      rows: rows.map((row) => [
        row.id,
        row.action,
        row.resourceType,
        row.resourceId ?? '',
        row.actorEmail ?? '',
        row.ipAddress ?? '',
        row.requestId ?? '',
        toIsoString(row.createdAt),
      ]),
      nextCursor: rows[rows.length - 1]!.id,
    };
  }

  private buildBaseExportQuery(executor: EntityManager) {
    return executor
      .createQueryBuilder()
      .select([
        're.id AS "id"',
        're.type AS "type"',
        're.format AS "format"',
        're.filters AS "filters"',
        's.code AS "status"',
        're.file_path AS "filePath"',
        're.file_name AS "fileName"',
        're.error_message AS "errorMessage"',
        're.requested_by AS "requestedBy"',
        're.completed_at AS "completedAt"',
        're.created_at AS "createdAt"',
        're.updated_at AS "updatedAt"',
      ])
      .from('report_exports', 're')
      .innerJoin('statuses', 's', 's.id = re.status_id');
  }

  private async findRawExportForUser(
    id: string,
    userId: string,
  ): Promise<RawReportExportRow> {
    const row = await this.buildBaseExportQuery(this.dataSource.manager)
      .where('re.id = :id AND re.requested_by = :userId', { id, userId })
      .getRawOne<RawReportExportRow>();

    if (!row) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'i18n:errors.exportNotFound',
      });
    }

    return row;
  }
}
