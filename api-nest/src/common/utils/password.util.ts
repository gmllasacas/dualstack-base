import * as bcrypt from 'bcrypt';
import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';

export const BCRYPT_COST = 12;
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
  return bcrypt.compare(plain, hash);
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
