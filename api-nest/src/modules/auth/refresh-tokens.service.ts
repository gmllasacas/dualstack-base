import * as crypto from 'node:crypto';
import {
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import { AuditService } from '../audit/audit.service.js';
import { ConfigurationService } from '../configuration/configuration.service.js';

interface RefreshTokenRow {
  id: string;
  userId: string;
  familyId: string;
  expiresAt: Date | string;
  revokedAt: Date | string | null;
  rememberMe?: boolean | number;
}

export interface IssuedRefreshToken {
  id: string;
  familyId: string;
  rawToken: string;
  expiresAt: Date;
  rememberMe: boolean;
}

export interface RotatedRefreshResult {
  userId: string;
  issuedToken: IssuedRefreshToken;
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

@Injectable()
export class RefreshTokensService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly configService: ConfigService<AppEnv, true>,
    private readonly auditService: AuditService,
    @Optional()
    private readonly configurationService?: ConfigurationService,
  ) {}

  async issueToken(
    userId: string,
    meta: RequestMetadata,
    familyId: string = generateUuidV7(),
    manager?: EntityManager,
    rememberMe = false,
  ): Promise<IssuedRefreshToken> {
    const executor = manager ?? this.dataSource.manager;
    const ttlSeconds = this.configurationService
      ? await this.configurationService.getNumber(
          'security.refresh_token_ttl',
          604800,
        )
      : 604800;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const id = generateUuidV7();
    const rawToken = generateOpaqueToken();
    const tokenHash = hashRefreshToken(rawToken);

    await executor
      .createQueryBuilder()
      .insert()
      .into('refresh_tokens')
      .values({
        id,
        user_id: userId,
        token_hash: tokenHash,
        family_id: familyId,
        expires_at: expiresAt,
        revoked_at: null,
        replaced_by_id: null,
        ip_address: meta.ipAddress,
        user_agent: meta.userAgent,
        remember_me: rememberMe,
        created_at: now,
      })
      .execute();

    return { id, familyId, rawToken, expiresAt, rememberMe };
  }

  async rotateToken(
    rawToken: string,
    meta: RequestMetadata,
  ): Promise<RotatedRefreshResult> {
    const tokenHash = hashRefreshToken(rawToken);
    const now = new Date();

    const existing = await this.dataSource
      .createQueryBuilder()
      .select([
        'rt.id AS "id"',
        'rt.user_id AS "userId"',
        'rt.family_id AS "familyId"',
        'rt.expires_at AS "expiresAt"',
        'rt.revoked_at AS "revokedAt"',
        'rt.remember_me AS "rememberMe"',
      ])
      .from('refresh_tokens', 'rt')
      .where('rt.token_hash = :tokenHash', { tokenHash })
      .getRawOne<RefreshTokenRow>();

    if (!existing) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    if (existing.revokedAt !== null) {
      await this.handleReuseDetected(existing, meta, now);
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    const expiresAt =
      existing.expiresAt instanceof Date
        ? existing.expiresAt
        : new Date(existing.expiresAt);
    if (expiresAt <= now) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    const userRow = await this.dataSource
      .createQueryBuilder()
      .select(['u.id AS "id"', 's.code AS "status"'])
      .from('users', 'u')
      .innerJoin('statuses', 's', 's.id = u.status_id')
      .where('u.id = :userId AND u.deleted_at IS NULL', {
        userId: existing.userId,
      })
      .getRawOne<{ id: string; status: string }>();

    if (!userRow) {
      await this.revokeTokenById(existing.id, now);
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    if (userRow.status !== 'active') {
      await this.revokeTokenById(existing.id, now);
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.accountInactive',
      });
    }

    const issuedToken = await this.dataSource.transaction(async (manager) => {
      const next = await this.issueToken(
        existing.userId,
        meta,
        existing.familyId,
        manager,
        Boolean(existing.rememberMe),
      );

      const updateResult = await manager
        .createQueryBuilder()
        .update('refresh_tokens')
        .set({
          revoked_at: now,
          replaced_by_id: next.id,
        })
        .where('id = :id AND revoked_at IS NULL', { id: existing.id })
        .execute();

      if (!updateResult.affected) {
        throw new UnauthorizedException({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'i18n:errors.unauthorized',
        });
      }

      return next;
    });

    return {
      userId: existing.userId,
      issuedToken,
    };
  }

  async revokeByRawToken(
    rawToken: string,
    manager?: EntityManager,
  ): Promise<void> {
    const executor = manager ?? this.dataSource.manager;
    const tokenHash = hashRefreshToken(rawToken);
    await executor
      .createQueryBuilder()
      .update('refresh_tokens')
      .set({ revoked_at: new Date() })
      .where('token_hash = :tokenHash AND revoked_at IS NULL', { tokenHash })
      .execute();
  }

  async revokeAllForUser(
    userId: string,
    now: Date = new Date(),
    manager?: EntityManager,
  ): Promise<void> {
    const executor = manager ?? this.dataSource.manager;
    await executor
      .createQueryBuilder()
      .update('refresh_tokens')
      .set({ revoked_at: now })
      .where('user_id = :userId AND revoked_at IS NULL', { userId })
      .execute();
  }

  private async revokeTokenById(id: string, now: Date): Promise<void> {
    await this.dataSource
      .createQueryBuilder()
      .update('refresh_tokens')
      .set({ revoked_at: now })
      .where('id = :id AND revoked_at IS NULL', { id })
      .execute();
  }

  private async handleReuseDetected(
    token: RefreshTokenRow,
    meta: RequestMetadata,
    now: Date,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update('refresh_tokens')
        .set({ revoked_at: now })
        .where('family_id = :familyId AND revoked_at IS NULL', {
          familyId: token.familyId,
        })
        .execute();

      await this.auditService.record(
        {
          actorId: token.userId,
          action: 'AUTH_TOKEN_REUSE_DETECTED',
          resourceType: 'refresh_token',
          resourceId: token.id,
          metadata: {
            familyId: token.familyId,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });
  }
}
