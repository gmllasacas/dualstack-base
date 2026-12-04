import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import { pinoHttp } from 'pino-http';
import { validateEnv } from './env.validation.js';
import {
  buildPinoHttpOptions,
  formatReducedErrorLine,
} from './logger.config.js';

describe('buildPinoHttpOptions', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes concise JSON to app.log, full errors to error.log, and 1-line summaries to error.reduced.log', () => {
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-logs-'));
    tempDirs.push(logDir);

    const env = validateEnv({
      APP_ENV: 'local',
      DB_CONNECTION: 'postgres',
      DB_HOST: '127.0.0.1',
      DB_DATABASE: 'app',
      DB_USERNAME: 'postgres',
      DB_PASSWORD: '',
      JWT_SECRET: 'test-jwt-secret-key-at-least-32-bytes-long-2026',
      CORS_ORIGINS: 'https://web.example.test',
      SEED_SUPER_ADMIN_EMAIL: 'superadmin@example.com',
      SEED_SUPER_ADMIN_PASSWORD: 'ChangeMe12345!',
      SEED_ADMIN_EMAIL: 'admin@example.com',
      SEED_ADMIN_PASSWORD: 'ChangeMe12345!',
      STORAGE_LOG_PATH: logDir,
    });

    const capturedStdout: string[] = [];
    const stdoutStream = new PassThrough();
    stdoutStream.on('data', (chunk: Buffer) => {
      capturedStdout.push(chunk.toString('utf8'));
    });

    const options = buildPinoHttpOptions(new ConfigService(env), stdoutStream);
    const httpLogger = pinoHttp(options);

    httpLogger.logger.info('Boot sequence completed');
    httpLogger.logger.error(
      {
        err: new Error('Simulated database failure'),
        context: 'AllExceptionsFilter',
        requestId: '01a22505-1a30-777b-b8c1-3a8d0d9bb47e',
        method: 'GET',
        url: '/api/v1/statuses?entityType=client',
      },
      'Unhandled exception',
    );

    const appLog = fs.readFileSync(path.join(logDir, 'app.log'), 'utf8');
    const errorLog = fs.readFileSync(path.join(logDir, 'error.log'), 'utf8');
    const reducedLog = fs.readFileSync(
      path.join(logDir, 'error.reduced.log'),
      'utf8',
    );

    expect(capturedStdout.join('')).toContain('Boot sequence completed');
    expect(appLog).toContain('Boot sequence completed');
    expect(appLog).not.toContain('"pid":');
    expect(appLog).not.toContain('"hostname":');
    expect(errorLog).not.toContain('Boot sequence completed');
    expect(errorLog).toContain('Simulated database failure');

    const reducedLines = reducedLog.trim().split('\n');
    expect(reducedLines).toHaveLength(1);
    expect(reducedLines[0]).toContain(
      'ERROR [AllExceptionsFilter] req=01a22505-1a30-777b-b8c1-3a8d0d9bb47e GET /api/v1/statuses?entityType=client -> Error: Simulated database failure',
    );
  });

  it('formats reduced error line highlighting first src/ stack frame', () => {
    const line = formatReducedErrorLine(
      JSON.stringify({
        level: 50,
        time: '2026-11-29T02:35:00.123Z',
        context: 'AllExceptionsFilter',
        requestId: '01a22505-1a30-777b-b8c1-3a8d0d9bb47e',
        method: 'GET',
        url: '/api/v1/statuses',
        err: {
          type: 'QueryFailedError',
          message: 'relation "statuses" does not exist',
          stack:
            'QueryFailedError: relation "statuses" does not exist\n    at PostgresQueryRunner.query (D:\\laragon\\www\\arm\\api-nest\\node_modules\\typeorm\\foo.js:10:5)\n    at StatusesService.findAll (D:\\laragon\\www\\arm\\api-nest\\src\\modules\\statuses\\statuses.service.ts:50:18)',
        },
      }),
    );

    expect(line).toBe(
      '[2026-11-29T02:35:00.123Z] ERROR [AllExceptionsFilter] req=01a22505-1a30-777b-b8c1-3a8d0d9bb47e GET /api/v1/statuses -> QueryFailedError: relation "statuses" does not exist (src/modules/statuses/statuses.service.ts:50:18)\n',
    );
  });

  it('uses silent level without creating log files when APP_ENV=test', () => {
    const logDir = path.join(os.tmpdir(), `arm-test-logs-${Date.now()}`);

    const env = validateEnv({
      APP_ENV: 'test',
      DB_CONNECTION: 'postgres',
      DB_HOST: '127.0.0.1',
      DB_DATABASE: 'app',
      DB_USERNAME: 'postgres',
      DB_PASSWORD: '',
      JWT_SECRET: 'test-jwt-secret-key-at-least-32-bytes-long-2026',
      CORS_ORIGINS: 'http://localhost:3000',
      SEED_SUPER_ADMIN_EMAIL: 'superadmin@example.com',
      SEED_SUPER_ADMIN_PASSWORD: 'ChangeMe12345!',
      SEED_ADMIN_EMAIL: 'admin@example.com',
      SEED_ADMIN_PASSWORD: 'ChangeMe12345!',
      STORAGE_LOG_PATH: logDir,
    });

    const options = buildPinoHttpOptions(new ConfigService(env));
    expect(options.level).toBe('silent');
    expect(options.stream).toBeUndefined();
    expect(fs.existsSync(logDir)).toBe(false);
  });
});
