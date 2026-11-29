/**
 * Escapes SQL LIKE wildcards (`\`, `%`, `_`) so user search terms are treated literally.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
