import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Options } from 'pino-http';
import pino from 'pino';
import type { RequestWithId } from '../common/middleware/request-id.middleware.js';
import { generateUuidV7 } from '../common/utils/uuid.util.js';
import type { AppEnv } from './env.validation.js';

interface PinoLogRecord {
  level?: number;
  time?: string | number;
  context?: string;
  requestId?: string;
  method?: string;
  url?: string;
  msg?: string;
  req?: { id?: string; method?: string; url?: string };
  err?: { type?: string; message?: string; stack?: string };
}

function extractFirstAppFrame(stack?: string): string | null {
  if (!stack) {
    return null;
  }
  const lines = stack
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('at '));

  if (lines.length === 0) {
    return null;
  }

  const appLine =
    lines.find(
      (line) =>
        (line.includes('/src/') || line.includes('\\src\\')) &&
        !line.includes('node_modules'),
    ) ?? lines[0];

  const match = /\(?([^()]+:\d+:\d+)\)?$/.exec(appLine);
  if (!match) {
    return appLine;
  }

  const normalized = match[1].replace(/\\/g, '/');
  const srcIndex = normalized.lastIndexOf('/src/');
  return srcIndex >= 0 ? normalized.slice(srcIndex + 1) : normalized;
}

export function formatReducedErrorLine(rawLine: string): string {
  const trimmed = rawLine.trim();
  if (!trimmed) {
    return '';
  }

  try {
    const parsed = JSON.parse(trimmed) as PinoLogRecord;
    const timestamp =
      typeof parsed.time === 'string'
        ? parsed.time
        : typeof parsed.time === 'number'
          ? new Date(parsed.time).toISOString()
          : new Date().toISOString();
    const levelLabel = (parsed.level ?? 50) >= 60 ? 'FATAL' : 'ERROR';
    const contextPart = parsed.context ? ` [${parsed.context}]` : '';
    const reqId = parsed.requestId ?? parsed.req?.id;
    const reqPart = reqId ? ` req=${reqId}` : '';

    const method = parsed.method ?? parsed.req?.method;
    const url = parsed.url ?? parsed.req?.url;
    const routePart = method && url ? ` ${method} ${url}` : '';

    let detail = parsed.msg ?? 'Error';
    if (parsed.err) {
      const errType = parsed.err.type || 'Error';
      const errMsg = parsed.err.message || detail;
      const frame = extractFirstAppFrame(parsed.err.stack);
      detail = frame ? `${errType}: ${errMsg} (${frame})` : `${errType}: ${errMsg}`;
    }

    return `[${timestamp}] ${levelLabel}${contextPart}${reqPart}${routePart} -> ${detail}\n`;
  } catch {
    return `${trimmed}\n`;
  }
}

function createReducedErrorStream(filePath: string): pino.DestinationStream {
  const destination = pino.destination({
    dest: filePath,
    mkdir: true,
    sync: true,
  });

  return {
    write(chunk: string): void {
      for (const line of chunk.split('\n')) {
        const formatted = formatReducedErrorLine(line);
        if (formatted) {
          destination.write(formatted);
        }
      }
    },
  };
}

/**
 * Builds concise pino-http configuration writing:
 * - stdout + `<STORAGE_LOG_PATH>/app.log`: compact single-line JSON without header noise
 * - `<STORAGE_LOG_PATH>/error.log`: compact JSON for error-level logs with stack traces
 * - `<STORAGE_LOG_PATH>/error.reduced.log`: 1-line human-readable error summaries
 * Returns a silent logger without file I/O when APP_ENV=test.
 */
export function buildPinoHttpOptions(
  config: ConfigService<AppEnv, true>,
  stdoutStream: NodeJS.WritableStream = process.stdout,
): Options {
  const appEnv = config.get('APP_ENV', { infer: true });
  const level = appEnv === 'test' ? 'silent' : 'info';

  const baseOptions: Options = {
    level,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    quietReqLogger: true,
    genReqId: (req) => (req as RequestWithId).requestId ?? generateUuidV7(),
    customProps: (req) => ({
      requestId: (req as RequestWithId).requestId,
    }),
    customLogLevel: (_req, res, error) => {
      if (error || res.statusCode >= 400) {
        return 'warn';
      }
      return 'info';
    },
    customSuccessMessage: (req, res, responseTime) =>
      `${req.method} ${req.url} -> ${res.statusCode} (${responseTime}ms)`,
    customErrorMessage: (req, res) =>
      `${req.method} ${req.url} -> ${res.statusCode}`,
    serializers: {
      req: (req: { id?: unknown; method?: string; url?: string }) => ({
        id: req.id,
        method: req.method,
        url: req.url,
      }),
      res: (res: { statusCode?: number }) => ({
        statusCode: res.statusCode,
      }),
      err: (err: Error & { code?: string }) => ({
        type: err.name,
        message: err.message,
        ...(err.code ? { code: err.code } : {}),
        stack: err.stack,
      }),
    },
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
    ],
  };

  if (appEnv === 'test') {
    return baseOptions;
  }

  const logDir = path.resolve(config.get('STORAGE_LOG_PATH', { infer: true }));
  fs.mkdirSync(logDir, { recursive: true });

  const appLogStream = pino.destination({
    dest: path.join(logDir, 'app.log'),
    mkdir: true,
    sync: true,
  });
  const errorLogStream = pino.destination({
    dest: path.join(logDir, 'error.log'),
    mkdir: true,
    sync: true,
  });
  const reducedErrorStream = createReducedErrorStream(
    path.join(logDir, 'error.reduced.log'),
  );

  return {
    ...baseOptions,
    stream: pino.multistream([
      { level, stream: stdoutStream },
      { level, stream: appLogStream },
      { level: 'error', stream: errorLogStream },
      { level: 'error', stream: reducedErrorStream },
    ]),
  };
}
