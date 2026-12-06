import { getApiBaseUrl } from "@/lib/api/client";

export function resolveApiOrigin(apiUrl = getApiBaseUrl()): string {
  try {
    return new URL(apiUrl).origin;
  } catch {
    return "http://localhost:3001";
  }
}

export function generateCspNonce(): string {
  return btoa(crypto.randomUUID());
}

export function buildCspHeader(
  nonce: string,
  options: { isDev?: boolean; apiOrigin?: string } = {}
): string {
  const isDev = options.isDev ?? process.env.NODE_ENV !== "production";
  const apiOrigin = options.apiOrigin ?? resolveApiOrigin();

  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${apiOrigin}`,
    "font-src 'self' data:",
    `connect-src 'self' ${apiOrigin}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  return directives.join("; ");
}
