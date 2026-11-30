import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseEnv } from 'node:util';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { validateEnv } from '../config/env.validation.js';
import { MIGRATIONS } from './migrations/index.js';

export function loadLocalEnvFile(): void {
  const candidates =
    process.env.NODE_ENV === 'test'
      ? ['.env.test', '.env.test.example']
      : ['.env'];
  const envPath = candidates
    .map((filename) => path.resolve(process.cwd(), filename))
    .find((candidatePath) => fs.existsSync(candidatePath));
  if (!envPath) {
    return;
  }
  const parsed = parseEnv(fs.readFileSync(envPath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined && value !== undefined) {
      process.env[key] = value;
    }
  }
}

export function createDataSourceOptions(
  rawEnv: Record<string, unknown> = process.env,
): DataSourceOptions {
  const env = validateEnv(rawEnv);

  const shared = {
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_DATABASE,
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    synchronize: false,
    migrations: MIGRATIONS,
    migrationsTableName: 'typeorm_migrations',
  };

  if (env.DB_CONNECTION === 'mysql') {
    return {
      type: 'mysql',
      ...shared,
      timezone: 'Z',
    };
  }

  return {
    type: 'postgres',
    ...shared,
  };
}

loadLocalEnvFile();

export const AppDataSource = new DataSource(createDataSourceOptions());
export default AppDataSource;
