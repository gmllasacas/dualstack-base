import { describe, expect, it } from "vitest";
import { buildCspHeader, generateCspNonce } from "../csp";

describe("CSP nonce helper", () => {
  it("builds production CSP without unsafe-inline or unsafe-eval in script-src", () => {
    const nonce = generateCspNonce();
    const header = buildCspHeader(nonce, {
      isDev: false,
      apiOrigin: "https://api.example.com",
    });

    expect(header).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(header).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(header).not.toContain("'unsafe-eval'");
    expect(header).toContain("img-src 'self' data: blob: https://api.example.com");
    expect(header).toContain("connect-src 'self' https://api.example.com");
    expect(header).toContain("frame-ancestors 'none'");
    expect(header).toContain("object-src 'none'");
  });

  it("includes unsafe-eval only in development mode and generates unique nonces", () => {
    const nonceA = generateCspNonce();
    const nonceB = generateCspNonce();
    expect(nonceA).not.toBe(nonceB);

    const header = buildCspHeader(nonceA, {
      isDev: true,
      apiOrigin: "http://localhost:3001",
    });

    expect(header).toContain(
      `script-src 'self' 'nonce-${nonceA}' 'strict-dynamic' 'unsafe-eval'`
    );
  });
});
