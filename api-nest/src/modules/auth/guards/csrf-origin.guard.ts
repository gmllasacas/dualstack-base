import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { ERROR_CODES } from '../../../common/constants/error-codes.js';
import type { AppEnv } from '../../../config/env.validation.js';

function extractOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

/**
 * Enforces CSRF protection on cookie-authenticated endpoints (/refresh, /logout)
 * by verifying X-Requested-With: fetch and matching Origin/Referer against CORS_ORIGINS.
 */
@Injectable()
export class CsrfOriginGuard implements CanActivate {
  private readonly allowedOrigins: Set<string>;

  constructor(configService: ConfigService<AppEnv, true>) {
    const origins = configService.get('CORS_ORIGINS', { infer: true });
    this.allowedOrigins = new Set(
      origins
        .map((origin) => extractOrigin(origin) ?? origin.trim())
        .filter((origin) => origin.length > 0),
    );
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();

    const requestedWith = request.header('x-requested-with')?.trim().toLowerCase();
    if (requestedWith !== 'fetch') {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.csrfInvalid',
      });
    }

    const originHeader = request.header('origin');
    const requestOrigin =
      originHeader !== undefined
        ? extractOrigin(originHeader)
        : extractOrigin(request.header('referer'));

    if (!requestOrigin || !this.allowedOrigins.has(requestOrigin)) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.csrfInvalid',
      });
    }

    return true;
  }
}
