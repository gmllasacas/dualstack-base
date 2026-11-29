import { BadRequestException, ParseUUIDPipe } from '@nestjs/common';
import { ERROR_CODES } from '../constants/error-codes.js';

/**
 * Validates route `:id` UUID parameters and emits CONTRACT.md 400 BAD_REQUEST,
 * preventing PostgreSQL invalid-uuid syntax errors.
 */
export function createUuidParamPipe(): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () =>
      new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'i18n:errors.invalidUuidParam',
      }),
  });
}
