import { validate as uuidValidate, v7 as uuidv7 } from 'uuid';

const STRICT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Generates a time-ordered UUID v7 string. */
export function generateUuidV7(): string {
  return uuidv7();
}

/** Validates that a candidate string is a well-formed 36-character UUID. */
export function isValidUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    STRICT_UUID_REGEX.test(value) &&
    uuidValidate(value)
  );
}
