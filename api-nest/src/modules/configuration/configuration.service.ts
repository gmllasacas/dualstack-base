import {
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { isValidTimeZone, toIsoString } from '../../common/utils/date.util.js';
import {
  resolveUploadedImage,
  saveUploadedImage,
  type UploadedImageFile,
} from '../../common/utils/image-upload.util.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import type { UpdateConfigurationDto } from './dto/update-configuration.dto.js';

export type ConfigurationValueType =
  | 'string'
  | 'url'
  | 'boolean'
  | 'number'
  | 'json';

export interface ConfigurationItem {
  id: string;
  key: string;
  value: string | null;
  valueType: ConfigurationValueType;
  group: string;
  description: string | null;
  isPublic: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicConfiguration {
  siteTitle: string;
  siteSubtitle: string;
  siteIcon: string | null;
  siteLogo: string | null;
  [key: string]: string | null;
}

interface RawConfigRow {
  id: string;
  key: string;
  value: string | null;
  valueType: ConfigurationValueType;
  group: string;
  description: string | null;
  isPublic: boolean | number;
  updatedBy: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

const ALLOWED_DATE_FORMATS = new Set([
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'MMM D, YYYY',
]);

const NUMERIC_BOUNDS: Record<string, { min: number; max: number; integer?: boolean }> = {
  'general.default_page_size': { min: 5, max: 100, integer: true },
  'security.password_min_length': { min: 8, max: 72, integer: true },
  'security.login_rate_limit': { min: 3, max: 100, integer: true },
  'security.access_token_ttl': { min: 60, max: 86400, integer: true },
  'security.refresh_token_ttl': { min: 300, max: 2592000, integer: true },
  'reports.max_days': { min: 1, max: 365, integer: true },
  'reports.max_rows': { min: 100, max: 500000, integer: true },
};

function toCamelKey(key: string): string {
  return key.replace(/[._-]([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

const LOCAL_ASSET_PATH_REGEX =
  /^\/(?!\/)[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/;

function isLocalAssetPath(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === '') return true;
  if (!LOCAL_ASSET_PATH_REGEX.test(trimmed)) {
    return false;
  }
  const segments = trimmed.split('/');
  return !segments.includes('.') && !segments.includes('..');
}

@Injectable()
export class ConfigurationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
  ) {}

  async getValue(key: string, defaultValue: string | null = null): Promise<string | null> {
    try {
      const row = await this.dataSource
        .createQueryBuilder()
        .select('c.value', 'value')
        .from('configurations', 'c')
        .where('c.key = :key', { key })
        .getRawOne<{ value: string | null }>();
      if (!row || row.value === null || row.value === '') {
        return defaultValue;
      }
      return row.value;
    } catch {
      return defaultValue;
    }
  }

  async getNumber(key: string, defaultValue: number): Promise<number> {
    const raw = await this.getValue(key, null);
    if (raw === null) {
      return defaultValue;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : defaultValue;
  }

  async getBoolean(key: string, defaultValue: boolean): Promise<boolean> {
    const raw = await this.getValue(key, null);
    if (raw === null) {
      return defaultValue;
    }
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return defaultValue;
  }

  async getPublic(): Promise<PublicConfiguration> {
    const rows = await this.dataSource
      .createQueryBuilder()
      .select([
        'c.key AS "key"',
        'c.value AS "value"',
      ])
      .from('configurations', 'c')
      .where('c.is_public = :isPublic', { isPublic: true })
      .orderBy('c.key', 'ASC')
      .getRawMany<{ key: string; value: string | null }>();

    const result: PublicConfiguration = {
      siteTitle: 'Project Base',
      siteSubtitle: 'Admin Console',
      siteIcon: '/favicon.ico',
      siteLogo: null,
      siteLoginImage: '/login-bg.jpg',
      generalTimezone: 'UTC',
      generalDateFormat: 'YYYY-MM-DD',
      generalDefaultPageSize: '20',
      systemMaintenanceMode: 'false',
      securityPasswordMinLength: '10',
      legalTermsOfService: null,
      legalPrivacyPolicy: null,
    };

    for (const row of rows) {
      result[toCamelKey(row.key)] = row.value ?? null;
    }

    return result;
  }

  async findAll(
    group?: string,
    executor?: EntityManager,
  ): Promise<ConfigurationItem[]> {
    const runner = executor ?? this.dataSource;
    const qb = runner
      .createQueryBuilder()
      .select([
        'c.id AS "id"',
        'c.key AS "key"',
        'c.value AS "value"',
        'c.value_type AS "valueType"',
        'c.group AS "group"',
        'c.description AS "description"',
        'c.is_public AS "isPublic"',
        'c.updated_by AS "updatedBy"',
        'c.created_at AS "createdAt"',
        'c.updated_at AS "updatedAt"',
      ])
      .from('configurations', 'c')
      .orderBy('c.group', 'ASC')
      .addOrderBy('c.key', 'ASC');

    if (group && group.trim() !== '') {
      qb.where('c.group = :group', { group: group.trim() });
    }

    const rows = await qb.getRawMany<RawConfigRow>();
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      value: row.value ?? null,
      valueType: row.valueType,
      group: row.group,
      description: row.description ?? null,
      isPublic: Boolean(row.isPublic),
      updatedBy: row.updatedBy ?? null,
      createdAt: toIsoString(row.createdAt),
      updatedAt: toIsoString(row.updatedAt),
    }));
  }

  async update(
    dto: UpdateConfigurationDto,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ConfigurationItem[]> {
    const existing = await this.findAll();
    const byKey = new Map(existing.map((item) => [item.key, item]));

    const details: Array<{ field: string; message: string }> = [];
    const normalizedEntries: Array<{
      key: string;
      before: string | null;
      after: string | null;
    }> = [];

    dto.entries.forEach((entry, idx) => {
      const target = byKey.get(entry.key);
      if (!target) {
        details.push({
          field: `entries.${idx}.key`,
          message: `Unknown configuration key: ${entry.key}`,
        });
        return;
      }

      const rawValue = entry.value === undefined ? null : entry.value;
      const normalized =
        rawValue === null || rawValue.trim() === '' ? null : rawValue.trim();

      if (normalized !== null) {
        const validationError = this.validateValueByType(
          entry.key,
          target.valueType,
          normalized,
        );
        if (validationError) {
          details.push({
            field: `entries.${idx}.value`,
            message: validationError,
          });
          return;
        }
      }

      normalizedEntries.push({
        key: entry.key,
        before: target.value,
        after: normalized,
      });
    });

    if (details.length > 0) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'i18n:errors.validationFailed',
        details,
      });
    }

    const now = new Date();
    const beforeDiff: Record<string, string | null> = {};
    const afterDiff: Record<string, string | null> = {};

    await this.dataSource.transaction(async (manager) => {
      for (const item of normalizedEntries) {
        beforeDiff[item.key] = item.before;
        afterDiff[item.key] = item.after;

        await manager
          .createQueryBuilder()
          .update('configurations')
          .set({
            value: item.after,
            updated_by: actor.id,
            updated_at: now,
          })
          .where('key = :key', { key: item.key })
          .execute();
      }

      await this.auditService.record(
        {
          actorId: actor.id,
          action: 'CONFIGURATION_UPDATED',
          resourceType: 'configuration',
          resourceId: null,
          changes: {
            before: beforeDiff,
            after: afterDiff,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    return this.findAll();
  }

  async uploadLogo(
    file: UploadedImageFile | undefined,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ConfigurationItem[]> {
    const filename = await saveUploadedImage(file, 'branding', 'logo', {
      width: 512,
      height: 512,
      fit: 'inside',
    });

    return this.update(
      {
        entries: [
          {
            key: 'site.logo',
            value: `/configuration/assets/${filename}`,
          },
        ],
      },
      actor,
      meta,
    );
  }

  async uploadIcon(
    file: UploadedImageFile | undefined,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ConfigurationItem[]> {
    const filename = await saveUploadedImage(file, 'branding', 'icon', {
      width: 64,
      height: 64,
      fit: 'cover',
    });

    return this.update(
      {
        entries: [
          {
            key: 'site.icon',
            value: `/configuration/assets/${filename}`,
          },
        ],
      },
      actor,
      meta,
    );
  }

  async uploadLoginImage(
    file: UploadedImageFile | undefined,
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<ConfigurationItem[]> {
    const filename = await saveUploadedImage(file, 'branding', 'login', {
      width: 1200,
      height: 1200,
      fit: 'inside',
    });

    return this.update(
      {
        entries: [
          {
            key: 'site.login_image',
            value: `/configuration/assets/${filename}`,
          },
        ],
      },
      actor,
      meta,
    );
  }

  async resolveAsset(
    filename: string,
  ): Promise<{ filePath: string; contentType: string }> {
    return resolveUploadedImage(filename, 'branding');
  }

  private validateValueByType(
    key: string,
    valueType: ConfigurationValueType,
    value: string,
  ): string | null {
    switch (valueType) {
      case 'url':
        if (!isLocalAssetPath(value)) {
          return 'Must be a valid local asset path starting with "/" (external URLs are not allowed)';
        }
        return null;
      case 'boolean':
        if (value !== 'true' && value !== 'false') {
          return 'Must be "true" or "false"';
        }
        return null;
      case 'number': {
        const num = Number(value);
        if (Number.isNaN(num) || !Number.isFinite(num)) {
          return 'Must be a valid finite number';
        }
        const bounds = NUMERIC_BOUNDS[key];
        if (bounds) {
          if (bounds.integer && !Number.isInteger(num)) {
            return 'Must be an integer';
          }
          if (num < bounds.min || num > bounds.max) {
            return `Must be between ${bounds.min} and ${bounds.max}`;
          }
        }
        return null;
      }
      case 'json':
        try {
          JSON.parse(value);
          return null;
        } catch {
          return 'Must be valid JSON';
        }
      case 'string':
      default:
        if (key === 'general.timezone' && !isValidTimeZone(value)) {
          return 'Must be a valid IANA timezone (e.g. UTC, America/New_York)';
        }
        if (key === 'general.date_format' && !ALLOWED_DATE_FORMATS.has(value)) {
          return `Must be one of: ${Array.from(ALLOWED_DATE_FORMATS).join(', ')}`;
        }
        return null;
    }
  }
}
