import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseEnv } from 'node:util';
import { DataSource } from 'typeorm';
import { type AppEnv, validateEnv } from '../src/config/env.validation.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import { seedDatabase } from '../src/database/seeds/seed.service.js';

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

function readTestEnvFile(): Record<string, string> {
  const candidates = ['.env.test', '.env.test.example'];
  for (const filename of candidates) {
    const filePath = path.resolve(process.cwd(), filename);
    if (fs.existsSync(filePath)) {
      const parsed = parseEnv(fs.readFileSync(filePath, 'utf8'));
      const result: Record<string, string> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (value !== undefined) {
          result[key] = value;
        }
      }
      return result;
    }
  }
  throw new Error('Missing .env.test or .env.test.example in api-nest/');
}

export function buildTestRawEnv(
  overrides: Record<string, string> = {},
): Record<string, string> {
  const fileEnv = readTestEnvFile();
  const merged: Record<string, string> = { ...fileEnv };

  for (const key of Object.keys(fileEnv)) {
    const processVal = process.env[key];
    if (processVal !== undefined) {
      merged[key] = processVal;
    }
  }

  // If shell/CI overrides DB_CONNECTION without specifying DB_PORT/DB_USERNAME, adjust defaults cleanly.
  if (
    process.env.DB_CONNECTION &&
    process.env.DB_CONNECTION !== fileEnv.DB_CONNECTION
  ) {
    if (
      process.env.DB_PORT === undefined ||
      process.env.DB_PORT === fileEnv.DB_PORT
    ) {
      merged.DB_PORT =
        process.env.DB_CONNECTION === 'mysql' ? '3306' : '5432';
    }
    if (
      process.env.DB_USERNAME === undefined ||
      process.env.DB_USERNAME === fileEnv.DB_USERNAME
    ) {
      merged.DB_USERNAME =
        process.env.DB_CONNECTION === 'mysql' ? 'root' : 'postgres';
    }
  }

  return {
    ...merged,
    ...overrides,
  };
}

export function buildTestEnv(overrides: Record<string, string> = {}): AppEnv {
  return validateEnv(buildTestRawEnv(overrides));
}

export const TEST_ALLOWED_ORIGIN = buildTestEnv().CORS_ORIGINS[0]!;
export const TEST_BLOCKED_ORIGIN = 'https://evil.example.test';

/**
 * Runs migrations, resets all canonical tables in FK-safe order,
 * and seeds baseline data into the isolated test database configured in .env.test.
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
