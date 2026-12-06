import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { PermissionsGuard } from './common/guards/permissions.guard.js';
import { I18nModule } from './common/i18n/i18n.module.js';
import { AppThrottlerGuard } from './common/throttler/app-throttler.guard.js';
import { RedisThrottlerStorage } from './common/throttler/redis-throttler.storage.js';
import { type AppEnv, validateEnv } from './config/env.validation.js';
import { buildPinoHttpOptions } from './config/logger.config.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard.js';
import { ClientsModule } from './modules/clients/clients.module.js';
import { ConfigurationModule } from './modules/configuration/configuration.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { StatusesModule } from './modules/statuses/statuses.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath:
        process.env.NODE_ENV === 'test'
          ? ['.env.test', '.env.test.example']
          : '.env',
      validate: validateEnv,
    }),
    I18nModule,
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({
        pinoHttp: buildPinoHttpOptions(config),
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => {
        const redisPassword = config.get('REDIS_PASSWORD', { infer: true });
        const appSlug = config.get('APP_SLUG', { infer: true });
        return {
          prefix: `${appSlug}:bull`,
          connection: {
            host: config.get('REDIS_HOST', { infer: true }),
            port: config.get('REDIS_PORT', { infer: true }),
            ...(redisPassword ? { password: redisPassword } : {}),
          },
        };
      },
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => {
        const redisPassword = config.get('REDIS_PASSWORD', { infer: true });
        return {
          throttlers: [
            {
              ttl: 60000,
              limit: 100,
            },
          ],
          storage: new RedisThrottlerStorage({
            appSlug: config.get('APP_SLUG', { infer: true }),
            appEnv: config.get('APP_ENV', { infer: true }),
            redisOptions: {
              host: config.get('REDIS_HOST', { infer: true }),
              port: config.get('REDIS_PORT', { infer: true }),
              ...(redisPassword ? { password: redisPassword } : {}),
            },
          }),
        };
      },
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => {
        const dbConnection = config.get('DB_CONNECTION', { infer: true });
        const shared = {
          host: config.get('DB_HOST', { infer: true }),
          port: config.get('DB_PORT', { infer: true }),
          database: config.get('DB_DATABASE', { infer: true }),
          username: config.get('DB_USERNAME', { infer: true }),
          password: config.get('DB_PASSWORD', { infer: true }),
          autoLoadEntities: true,
          synchronize: false,
          retryAttempts: 0,
          retryDelay: 1000,
        };

        if (dbConnection === 'mysql') {
          return {
            type: 'mysql' as const,
            ...shared,
            timezone: 'Z',
            connectTimeout: 5000,
          };
        }

        return {
          type: 'postgres' as const,
          ...shared,
          extra: {
            connectionTimeoutMillis: 5000,
          },
        };
      },
    }),
    AuditModule,
    AuthModule,
    ClientsModule,
    ConfigurationModule,
    HealthModule,
    ReportsModule,
    RolesModule,
    StatusesModule,
    UsersModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
  ],
})
export class AppModule {}
