import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import type { AppEnv } from '../../config/env.validation.js';
import { AuthUserRepository } from './auth-user.repository.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { CsrfOriginGuard } from './guards/csrf-origin.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RefreshTokensService } from './refresh-tokens.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
        signOptions: {
          algorithm: config.get('JWT_ALGORITHM', { infer: true }),
          issuer: config.get('JWT_ISSUER', { infer: true }),
          audience: config.get('JWT_AUDIENCE', { infer: true }),
          expiresIn: config.get('JWT_ACCESS_TTL', { infer: true }),
        },
        verifyOptions: {
          algorithms: [config.get('JWT_ALGORITHM', { infer: true })],
          issuer: config.get('JWT_ISSUER', { infer: true }),
          audience: config.get('JWT_AUDIENCE', { infer: true }),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthUserRepository,
    AuthService,
    RefreshTokensService,
    JwtStrategy,
    JwtAuthGuard,
    CsrfOriginGuard,
  ],
  exports: [AuthService, AuthUserRepository, RefreshTokensService, JwtAuthGuard],
})
export class AuthModule {}
