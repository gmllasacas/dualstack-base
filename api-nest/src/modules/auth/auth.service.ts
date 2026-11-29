import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import {
  DUMMY_BCRYPT_HASH,
  hashPassword,
  verifyPassword,
} from '../../common/utils/password.util.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import { AuditService } from '../audit/audit.service.js';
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
      status: string;
      roles: string[];
      permissions: string[];
    };
  };
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface RefreshResult {
  response: {
    accessToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
  };
  refreshToken: string;
  refreshExpiresAt: Date;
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
  ) {}

  async login(
    email: string,
    password: string,
    meta: RequestMetadata,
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

    const accessToken = await this.signAccessToken(user);
    const expiresIn = this.configService.get('JWT_ACCESS_TTL', { infer: true });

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
          status: user.status,
          roles: user.roles,
          permissions: user.permissions,
        },
      },
      refreshToken: issuedRefresh.rawToken,
      refreshExpiresAt: issuedRefresh.expiresAt,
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

    const accessToken = await this.signAccessToken(user);
    const expiresIn = this.configService.get('JWT_ACCESS_TTL', { infer: true });

    return {
      response: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn,
      },
      refreshToken: rotated.issuedToken.rawToken,
      refreshExpiresAt: rotated.issuedToken.expiresAt,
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
      status: user.status,
      lastLoginAt: user.lastLoginAt,
      roles: user.roles,
      permissions: user.permissions,
    };
  }

  async changePassword(
    user: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
    meta: RequestMetadata,
  ): Promise<{ success: true }> {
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

  private async signAccessToken(user: AuthenticatedUser): Promise<string> {
    const payload: JwtAccessPayload = {
      sub: user.id,
      email: user.email,
      jti: generateUuidV7(),
      tv: user.tokenVersion,
    };

    return this.jwtService.signAsync(payload);
  }
}
