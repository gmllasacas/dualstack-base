import { ConflictException } from '@nestjs/common';
import { ERROR_CODES } from '../constants/error-codes.js';

export const LIKE_ESCAPE_CHAR = '!';

/**
 * Escapes SQL LIKE wildcards (`!`, `%`, `_`) for portable `ESCAPE '!'` queries
 * across PostgreSQL and MySQL regardless of backslash-escape settings.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[!%_]/g, `${LIKE_ESCAPE_CHAR}$&`);
}

interface DbErrorShape {
  code?: unknown;
  errno?: unknown;
  driverError?: {
    code?: unknown;
    errno?: unknown;
  };
}

/** Detects PostgreSQL (`23505`) and MySQL (`ER_DUP_ENTRY` / `1062`) unique violations. */
export function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const shaped = error as DbErrorShape;
  const code = shaped.driverError?.code ?? shaped.code;
  const errno = shaped.driverError?.errno ?? shaped.errno;

  return code === '23505' || code === 'ER_DUP_ENTRY' || errno === 1062;
}

/** Wraps a write operation so concurrent unique-key races map to `409 CONFLICT`. */
export async function runWithUniqueConflict<T>(
  work: () => Promise<T>,
  messageKey: string,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: messageKey,
      });
    }
    throw error;
  }
}
