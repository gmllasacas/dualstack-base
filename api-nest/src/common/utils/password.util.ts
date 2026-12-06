import { UnprocessableEntityException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';
import { ERROR_CODES } from '../constants/error-codes.js';
import type { I18nService } from '../i18n/i18n.service.js';

export const BCRYPT_COST = 12;
export const PASSWORD_MIN_FLOOR = 8;
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_UTF8_BYTES = 72;

// Valid precomputed bcrypt hash ($2b$12$) used for constant-time dummy checks on missing users.
export const DUMMY_BCRYPT_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6D6J6V6k9oM7fQ9e9c2J8L4Q2W7r8eS';

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}

export async function verifyPassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  // PHP password_hash() emits $2y$, which is algorithmically identical to $2b$ but rejected by node-bcrypt.
  const normalizedHash = hash.startsWith('$2y$')
    ? `$2b$${hash.slice(4)}`
    : hash;
  return bcrypt.compare(plain, normalizedHash);
}

/**
 * Resolves the configured minimum password length from DB configuration,
 * clamped to [PASSWORD_MIN_FLOOR, PASSWORD_MAX_UTF8_BYTES].
 */
export async function resolvePasswordMinLength(configurationService?: {
  getNumber(key: string, defaultValue: number): Promise<number>;
}): Promise<number> {
  const raw = configurationService
    ? await configurationService.getNumber(
        'security.password_min_length',
        PASSWORD_MIN_LENGTH,
      )
    : PASSWORD_MIN_LENGTH;
  return Math.max(
    PASSWORD_MIN_FLOOR,
    Math.min(PASSWORD_MAX_UTF8_BYTES, Math.trunc(raw)),
  );
}

/**
 * Enforces the dynamic minimum password length policy and throws 422 VALIDATION_ERROR on failure.
 */
export async function assertPasswordMinLength(
  password: string,
  field: string,
  configurationService?: {
    getNumber(key: string, defaultValue: number): Promise<number>;
  },
  i18n?: I18nService,
): Promise<void> {
  const minLength = await resolvePasswordMinLength(configurationService);
  if (password.length < minLength) {
    throw new UnprocessableEntityException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'i18n:errors.validationFailed',
      details: [
        {
          field,
          message:
            i18n?.translate('validation.passwordMinLength', { minLength }) ??
            `Password must be at least ${minLength} characters long`,
        },
      ],
    });
  }
}

/**
 * Validates that a string does not exceed `maxBytes` when UTF-8 encoded
 * (prevents silent bcrypt truncation beyond 72 bytes).
 */
export function MaxUtf8Bytes(
  maxBytes: number,
  validationOptions?: ValidationOptions,
) {
  return (object: object, propertyName: string): void => {
    registerDecorator({
      name: 'maxUtf8Bytes',
      target: object.constructor,
      propertyName,
      constraints: [maxBytes],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          if (typeof value !== 'string') {
            return false;
          }
          const limit = args.constraints[0] as number;
          return Buffer.byteLength(value, 'utf8') <= limit;
        },
        defaultMessage(args: ValidationArguments): string {
          const limit = args.constraints[0] as number;
          return `${args.property} must not exceed ${limit} UTF-8 bytes`;
        },
      },
    });
  };
}
