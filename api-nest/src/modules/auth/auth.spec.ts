import {
  type ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { validate } from 'class-validator';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { hashPassword, verifyPassword } from '../../common/utils/password.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import type { AuthUserRepository } from './auth-user.repository.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { CsrfOriginGuard } from './guards/csrf-origin.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

function makeExecutionContext(
  headers: Record<string, string | undefined>,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        header: (name: string) => headers[name.toLowerCase()],
      }),
    }),
    getHandler: () => (() => undefined),
    getClass: () => Object,
  } as unknown as ExecutionContext;
}

describe('Auth unit security checks', () => {
  it('CsrfOriginGuard requires X-Requested-With: fetch and allowed Origin/Referer', () => {
    const config = new ConfigService({
      CORS_ORIGINS: ['http://localhost:3000'],
    }) as ConfigService<AppEnv, true>;
    const guard = new CsrfOriginGuard(config);

    expect(
      guard.canActivate(
        makeExecutionContext({
          'x-requested-with': 'fetch',
          origin: 'http://localhost:3000',
        }),
      ),
    ).toBe(true);

    expect(
      guard.canActivate(
        makeExecutionContext({
          'x-requested-with': 'fetch',
          referer: 'http://localhost:3000/dashboard',
        }),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        makeExecutionContext({
          origin: 'http://localhost:3000',
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        makeExecutionContext({
          'x-requested-with': 'fetch',
          origin: 'https://evil.example.com',
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('JwtAuthGuard maps TokenExpiredError to TOKEN_EXPIRED and missing token to UNAUTHORIZED', () => {
    const reflector = new Reflector();
    const guard = new JwtAuthGuard(reflector);

    const expiredError = Object.assign(new Error('jwt expired'), {
      name: 'TokenExpiredError',
    });

    try {
      guard.handleRequest(null, false, expiredError);
      expect.unreachable('Expected TOKEN_EXPIRED exception');
    } catch (error) {
      expect(error).toBeInstanceOf(UnauthorizedException);
      expect((error as UnauthorizedException).getResponse()).toMatchObject({
        code: ERROR_CODES.TOKEN_EXPIRED,
      });
    }

    try {
      guard.handleRequest(null, false, new Error('invalid token'));
      expect.unreachable('Expected UNAUTHORIZED exception');
    } catch (error) {
      expect(error).toBeInstanceOf(UnauthorizedException);
      expect((error as UnauthorizedException).getResponse()).toMatchObject({
        code: ERROR_CODES.UNAUTHORIZED,
      });
    }
  });

  it('JwtStrategy enforces token_version and active status', async () => {
    const config = new ConfigService({
      JWT_SECRET: 'test-jwt-secret-key-at-least-32-bytes-long-2026',
      JWT_ISSUER: 'app-api',
      JWT_AUDIENCE: 'app-web',
    }) as ConfigService<AppEnv, true>;

    const findByIdWithAccess = vi.fn();
    const repo = {
      findByIdWithAccess,
    } as unknown as AuthUserRepository;

    const strategy = new JwtStrategy(config, repo);

    findByIdWithAccess.mockResolvedValueOnce({
      id: 'u1',
      email: 'a@example.com',
      firstName: 'A',
      lastName: 'B',
      status: 'active',
      tokenVersion: 2,
      lastLoginAt: null,
      roles: [],
      permissions: [],
    });

    await expect(
      strategy.validate({ sub: 'u1', email: 'a@example.com', jti: 'j1', tv: 1, iat: 100, exp: 200 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    findByIdWithAccess.mockResolvedValueOnce({
      id: 'u1',
      email: 'a@example.com',
      firstName: 'A',
      lastName: 'B',
      status: 'suspended',
      tokenVersion: 1,
      lastLoginAt: null,
      roles: [],
      permissions: [],
    });

    await expect(
      strategy.validate({ sub: 'u1', email: 'a@example.com', jti: 'j1', tv: 1, iat: 100, exp: 200 }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      strategy.validate({ sub: 'u1', email: 'a@example.com', jti: 'j1', tv: 1 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('ChangePasswordDto enforces min 10 chars and max 72 UTF-8 bytes', async () => {
    const dto = new ChangePasswordDto();
    dto.currentPassword = 'ChangeMe12345!';
    dto.newPassword = 'á'.repeat(37); // 37 chars, 74 UTF-8 bytes

    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'newPassword')).toBe(true);
  });

  it('verifyPassword accepts PHP $2y$ bcrypt hashes as equivalent to $2b$', async () => {
    const plain = 'LaravelCreatedPass123!';
    const nodeHash = await hashPassword(plain);
    const phpHash = `$2y$${nodeHash.slice(4)}`;

    expect(await verifyPassword(plain, phpHash)).toBe(true);
    expect(await verifyPassword('WrongPassword123!', phpHash)).toBe(false);
  });
});
