import { DataSource } from 'typeorm';
import { type AppEnv, validateEnv } from '../src/config/env.validation.js';
import {
  createDataSourceOptions,
  loadLocalEnvFile,
} from '../src/database/data-source.js';
import { seedDatabase } from '../src/database/seeds/seed.service.js';

loadLocalEnvFile();

const TABLES_IN_DELETE_ORDER = [
  'report_exports',
  'audit_logs',
  'clients',
  'refresh_tokens',
  'user_roles',
  'role_permissions',
  'users',
  'roles',
  'permissions',
  'statuses',
] as const;

export function resolveTestDatabaseName(): string {
  if (process.env.TEST_DB_DATABASE) {
    return process.env.TEST_DB_DATABASE;
  }
  const baseDb = process.env.DB_DATABASE || 'app';
  return baseDb.endsWith('_test') ? baseDb : `${baseDb}_test`;
}

export function buildTestRawEnv(
  overrides: Record<string, string> = {},
): Record<string, string> {
  const dbConnection = process.env.DB_CONNECTION === 'mysql' ? 'mysql' : 'postgres';
  const defaultPort = dbConnection === 'mysql' ? '3306' : '5432';
  const defaultUser = dbConnection === 'mysql' ? 'root' : 'postgres';

  return {
    APP_ENV: 'test',
    APP_LOCALE: 'en',
    DB_CONNECTION: dbConnection,
    DB_HOST: process.env.DB_HOST ?? '127.0.0.1',
    DB_PORT: process.env.DB_PORT ?? defaultPort,
    DB_DATABASE: resolveTestDatabaseName(),
    DB_USERNAME: process.env.DB_USERNAME ?? defaultUser,
    DB_PASSWORD: process.env.DB_PASSWORD ?? '',
    REDIS_HOST: process.env.REDIS_HOST ?? '127.0.0.1',
    REDIS_PORT: process.env.REDIS_PORT ?? '6379',
    REDIS_PASSWORD: process.env.REDIS_PASSWORD ?? '',
    JWT_SECRET: 'test-jwt-secret-key-at-least-32-bytes-long-2026',
    CORS_ORIGINS: 'http://localhost:3000',
    SEED_ADMIN_EMAIL: 'admin@example.com',
    SEED_ADMIN_PASSWORD: 'ChangeMe12345!',
    SWAGGER_ENABLED: 'true',
    HEALTH_DETAILS: 'true',
    ...overrides,
  };
}

export function buildTestEnv(overrides: Record<string, string> = {}): AppEnv {
  return validateEnv(buildTestRawEnv(overrides));
}

/**
 * Runs migrations, resets all canonical tables in FK-safe order,
 * and seeds baseline data into the isolated *_test database.
 */
export async function resetAndSeedTestDatabase(
  overrides: Record<string, string> = {},
): Promise<AppEnv> {
  const rawEnv = buildTestRawEnv(overrides);
  const env = validateEnv(rawEnv);
  const dataSource = new DataSource(createDataSourceOptions(rawEnv));

  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
    await dataSource.transaction(async (manager) => {
      for (const table of TABLES_IN_DELETE_ORDER) {
        await manager.query(`DELETE FROM ${table}`);
      }
    });
    await seedDatabase(dataSource, env);
    return env;
  } finally {
    await dataSource.destroy();
  }
}
