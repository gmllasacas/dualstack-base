import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ERROR_CODES } from '../../../common/constants/error-codes.js';
import type { AppEnv } from '../../../config/env.validation.js';
import { AuthUserRepository } from '../auth-user.repository.js';
import type {
  AuthenticatedUser,
  JwtAccessPayload,
} from '../types/auth.types.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService<AppEnv, true>,
    private readonly authUserRepository: AuthUserRepository,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get('JWT_SECRET', { infer: true }),
      algorithms: ['HS256'],
      issuer: configService.get('JWT_ISSUER', { infer: true }),
      audience: configService.get('JWT_AUDIENCE', { infer: true }),
    });
  }

  async validate(payload: JwtAccessPayload): Promise<AuthenticatedUser> {
    if (
      typeof payload?.sub !== 'string' ||
      typeof payload?.email !== 'string' ||
      typeof payload?.tv !== 'number' ||
      typeof payload?.jti !== 'string' ||
      typeof payload?.iat !== 'number' ||
      typeof payload?.exp !== 'number'
    ) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    const user = await this.authUserRepository.findByIdWithAccess(payload.sub);
    if (!user || user.tokenVersion !== payload.tv) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'i18n:errors.unauthorized',
      });
    }

    if (user.status !== 'active') {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'i18n:errors.accountInactive',
      });
    }

    return user;
  }
}
