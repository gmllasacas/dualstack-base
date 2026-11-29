const MAX_EMAIL_LENGTH = 255;

/**
 * Generates `<original_email>.delete.<epoch_ms>` truncated to <= 255 chars
 * so soft-deleted users and clients liberate their email for reuse.
 */
export function buildLiberatedEmail(
  originalEmail: string,
  epochMs: number = Date.now(),
): string {
  const suffix = `.delete.${epochMs}`;
  const maxPrefixLen = MAX_EMAIL_LENGTH - suffix.length;
  const prefix =
    originalEmail.length > maxPrefixLen
      ? originalEmail.slice(0, maxPrefixLen)
      : originalEmail;
  return `${prefix}${suffix}`;
}
