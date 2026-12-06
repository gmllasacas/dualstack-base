import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { I18nService } from '../../common/i18n/i18n.service.js';
import {
  resolveUploadedImage,
  saveUploadedImage,
  type UploadedImageFile,
} from '../../common/utils/image-upload.util.js';
import {
  assertPasswordMinLength,
  DUMMY_BCRYPT_HASH,
  hashPassword,
  verifyPassword,
} from '../../common/utils/password.util.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { runWithUniqueConflict } from '../../common/utils/sql.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import { AuditService } from '../audit/audit.service.js';
import { ConfigurationService } from '../configuration/configuration.service.js';
import { AuthUserRepository } from './auth-user.repository.js';
import { RefreshTokensService } from './refresh-tokens.service.js';
import type {
  AuthenticatedUser,
  JwtAccessPayload,
} from './types/auth.types.js';

export interface LoginResult {
  response: {
    accessToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
    user: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      avatarUrl: string | null;
      status: string;
      lastLoginAt: string | null;
      createdAt: string | null;
      roles: string[];
      permissions: string[];
    };
  };
  refreshToken: string;
  refreshExpiresAt: Date;
  rememberMe: boolean;
}

export interface RefreshResult {
  response: {
    accessToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
  };
  refreshToken: string;
  refreshExpiresAt: Date;
  rememberMe: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly configService: ConfigService<AppEnv, true>,
    private readonly jwtService: JwtService,
    private readonly authUserRepository: AuthUserRepository,
    private readonly refreshTokensService: RefreshTokensService,
    private readonly auditService: AuditService,
    @Optional()
    private readonly configurationService?: ConfigurationService,
    @Optional()
    private readonly i18n?: I18nService,
  ) {}

  async login(
    email: string,
    password: string,
    meta: RequestMetadata,
    rememberMe = false,
  ): Promise<LoginResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.authUserRepository.findByEmailForLogin(normalizedEmail);

    if (!user) {
      await verifyPassword(password, DUMMY_BCRYPT_HASH);
      await this.auditService.record({
        actorId: null,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'auth',
        metadata: { email: normalizedEmail, reason: 'user_not_found' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.invalidCredentials',
      });
    }

    const passwordMatches = await verifyPassword(password, user.passwordHash);
    if (!passwordMatches) {
      await this.auditService.record({
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { reason: 'invalid_password' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.invalidCredentials',
      });
    }

    if (user.status !== 'active') {
      await this.auditService.record({
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { reason: 'account_not_active', status: user.status },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.accountInactive',
      });
    }

    const now = new Date();
    const issuedRefresh = await this.dataSource.transaction(async (manager) => {
      await this.authUserRepository.updateLastLogin(user.id, now, manager);
      const token = await this.refreshTokensService.issueToken(
        user.id,
        meta,
        generateUuidV7(),
        manager,
        rememberMe,
      );
      await this.auditService.record(
        {
          actorId: user.id,
          action: 'AUTH_LOGIN_SUCCESS',
          resourceType: 'user',
          resourceId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
      return token;
    });

    const expiresIn = await this.getAccessTokenTtl();
    const accessToken = await this.signAccessToken(user, expiresIn);

    return {
      response: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          avatarUrl: user.avatarUrl ?? null,
          status: user.status,
          lastLoginAt: user.lastLoginAt ?? null,
          createdAt: user.createdAt ?? null,
          roles: user.roles,
          permissions: user.permissions,
        },
      },
      refreshToken: issuedRefresh.rawToken,
      refreshExpiresAt: issuedRefresh.expiresAt,
      rememberMe: issuedRefresh.rememberMe,
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<RefreshResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    const rotated = await this.refreshTokensService.rotateToken(
      rawRefreshToken,
      meta,
    );

    const user = await this.authUserRepository.findByIdWithAccess(
      rotated.userId,
    );
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    const expiresIn = await this.getAccessTokenTtl();
    const accessToken = await this.signAccessToken(user, expiresIn);

    return {
      response: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn,
      },
      refreshToken: rotated.issuedToken.rawToken,
      refreshExpiresAt: rotated.issuedToken.expiresAt,
      rememberMe: rotated.issuedToken.rememberMe,
    };
  }

  async logout(
    user: AuthenticatedUser,
    rawRefreshToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<{ success: true }> {
    const now = new Date();
    await this.dataSource.transaction(async (manager) => {
      if (rawRefreshToken) {
        await this.refreshTokensService.revokeByRawToken(
          rawRefreshToken,
          manager,
        );
      }
      await this.authUserRepository.incrementTokenVersion(user.id, now, manager);
      await this.auditService.record(
        {
          actorId: user.id,
          action: 'AUTH_LOGOUT',
          resourceType: 'user',
          resourceId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    return { success: true };
  }

  getMe(user: AuthenticatedUser) {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      avatarUrl: user.avatarUrl ?? null,
      status: user.status,
      lastLoginAt: user.lastLoginAt ?? null,
      createdAt: user.createdAt ?? null,
      roles: user.roles,
      permissions: user.permissions,
    };
  }

  async updateProfile(
    user: AuthenticatedUser,
    input: { firstName: string; lastName: string },
    meta: RequestMetadata,
  ) {
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    const now = new Date();

    if (firstName !== user.firstName || lastName !== user.lastName) {
      await this.dataSource.transaction(async (manager) => {
        await manager
          .createQueryBuilder()
          .update('users')
          .set({
            first_name: firstName,
            last_name: lastName,
            updated_at: now,
          })
          .where('id = :id AND deleted_at IS NULL', { id: user.id })
          .execute();

        await this.auditService.record(
          {
            actorId: user.id,
            action: 'AUTH_PROFILE_UPDATED',
            resourceType: 'user',
            resourceId: user.id,
            changes: {
              before: {
                firstName: user.firstName,
                lastName: user.lastName,
              },
              after: {
                firstName,
                lastName,
              },
            },
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          manager,
        );
      });
    }

    return this.getMe({
      ...user,
      firstName,
      lastName,
    });
  }

  async changeEmail(
    user: AuthenticatedUser,
    input: { email: string; currentPassword: string },
    meta: RequestMetadata,
  ) {
    const currentHash = await this.authUserRepository.findPasswordHashById(
      user.id,
    );
    if (!currentHash) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    const matches = await verifyPassword(input.currentPassword, currentHash);
    if (!matches) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.invalidCurrentPassword',
      });
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    if (normalizedEmail !== user.email) {
      const existing = await this.dataSource
        .createQueryBuilder()
        .select('u.id', 'id')
        .from('users', 'u')
        .where('u.email = :email AND u.id != :id', {
          email: normalizedEmail,
          id: user.id,
        })
        .getRawOne<{ id: string }>();

      if (existing) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'i18n:errors.emailAlreadyExists',
        });
      }

      const now = new Date();
      await runWithUniqueConflict(
        () =>
          this.dataSource.transaction(async (manager) => {
            await manager
              .createQueryBuilder()
              .update('users')
              .set({
                email: normalizedEmail,
                updated_at: now,
              })
              .where('id = :id AND deleted_at IS NULL', { id: user.id })
              .execute();

            await this.auditService.record(
              {
                actorId: user.id,
                action: 'AUTH_EMAIL_CHANGED',
                resourceType: 'user',
                resourceId: user.id,
                changes: {
                  before: { email: user.email },
                  after: { email: normalizedEmail },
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
    }

    return this.getMe({
      ...user,
      email: normalizedEmail,
    });
  }

  getMyActivity(
    user: AuthenticatedUser,
    query: { page?: number; limit?: number; sortOrder?: 'asc' | 'desc' },
  ) {
    return this.auditService.findAll({
      actorId: user.id,
      page: query.page ?? 1,
      limit: query.limit ?? 10,
      sortOrder: query.sortOrder ?? 'desc',
    });
  }

  async uploadAvatar(
    user: AuthenticatedUser,
    file: UploadedImageFile | undefined,
    meta: RequestMetadata,
  ): Promise<{ avatarUrl: string }> {
    const filename = await saveUploadedImage(file, 'avatars', 'avatar', {
      width: 256,
      height: 256,
      fit: 'cover',
    });
    const avatarUrl = `/auth/avatars/${filename}`;
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update('users')
        .set({ avatar_url: avatarUrl, updated_at: now })
        .where('id = :id AND deleted_at IS NULL', { id: user.id })
        .execute();

      await this.auditService.record(
        {
          actorId: user.id,
          action: 'AUTH_AVATAR_UPDATED',
          resourceType: 'user',
          resourceId: user.id,
          changes: {
            before: { avatarUrl: user.avatarUrl ?? null },
            after: { avatarUrl },
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    return { avatarUrl };
  }

  async removeAvatar(
    user: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<{ success: true }> {
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update('users')
        .set({ avatar_url: null, updated_at: now })
        .where('id = :id AND deleted_at IS NULL', { id: user.id })
        .execute();

      await this.auditService.record(
        {
          actorId: user.id,
          action: 'AUTH_AVATAR_UPDATED',
          resourceType: 'user',
          resourceId: user.id,
          changes: {
            before: { avatarUrl: user.avatarUrl ?? null },
            after: { avatarUrl: null },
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

  resolveAvatarAsset(
    filename: string,
  ): Promise<{ filePath: string; contentType: string }> {
    return resolveUploadedImage(filename, 'avatars');
  }

  async changePassword(
    user: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
    meta: RequestMetadata,
  ): Promise<{ success: true }> {
    await assertPasswordMinLength(
      newPassword,
      'newPassword',
      this.configurationService,
      this.i18n,
    );

    const currentHash = await this.authUserRepository.findPasswordHashById(
      user.id,
    );
    if (!currentHash) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    const matches = await verifyPassword(currentPassword, currentHash);
    if (!matches) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.invalidCurrentPassword',
      });
    }

    const newHash = await hashPassword(newPassword);
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      await this.authUserRepository.updatePasswordHash(
        user.id,
        newHash,
        now,
        manager,
      );
      await this.refreshTokensService.revokeAllForUser(user.id, now, manager);
      await this.auditService.record(
        {
          actorId: user.id,
          action: 'AUTH_PASSWORD_CHANGED',
          resourceType: 'user',
          resourceId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        manager,
      );
    });

    return { success: true };
  }

  private async getAccessTokenTtl(): Promise<number> {
    if (!this.configurationService) {
      return 900;
    }
    return this.configurationService.getNumber('security.access_token_ttl', 900);
  }

  private async signAccessToken(
    user: AuthenticatedUser,
    expiresIn: number,
  ): Promise<string> {
    const payload: JwtAccessPayload = {
      sub: user.id,
      email: user.email,
      jti: generateUuidV7(),
      tv: user.tokenVersion,
    };

    return this.jwtService.signAsync(payload, { expiresIn });
  }
}
