import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  getAccessToken,
  resolveApiAssetUrl,
  setAccessToken,
} from "../client";

describe("API client single-flight refresh", () => {
  beforeEach(() => {
    setAccessToken("expired-token");
    vi.restoreAllMocks();
  });

  it("coalesces concurrent 401 TOKEN_EXPIRED responses into a single /auth/refresh call with X-Requested-With and retries both requests", async () => {
    let refreshCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);

      if (url.endsWith("/auth/refresh")) {
        refreshCount += 1;
        expect(init?.method).toBe("POST");
        expect(init?.credentials).toBe("include");
        expect(headers.get("X-Requested-With")).toBe("fetch");
        return new Response(
          JSON.stringify({
            data: {
              accessToken: "fresh-token",
              tokenType: "Bearer",
              expiresIn: 900,
            },
            meta: { requestId: "req-refresh" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      const authHeader = headers.get("Authorization");
      if (authHeader === "Bearer expired-token") {
        return new Response(
          JSON.stringify({
            error: {
              code: "TOKEN_EXPIRED",
              message: "Token expired",
              details: [],
            },
            meta: {
              statusCode: 401,
              requestId: "req-401",
              timestamp: "2026-12-01T00:00:00.000Z",
            },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        );
      }

      if (authHeader === "Bearer fresh-token") {
        return new Response(
          JSON.stringify({
            data: { ok: url },
            meta: { requestId: "req-ok" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(null, { status: 500 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const [res1, res2] = await Promise.all([
      apiRequest<{ ok: string }>("/users", { method: "GET" }),
      apiRequest<{ ok: string }>("/clients", { method: "GET" }),
    ]);

    expect(refreshCount).toBe(1);
    expect(getAccessToken()).toBe("fresh-token");
    expect(res1.data.ok).toContain("/users");
    expect(res2.data.ok).toContain("/clients");
  });

  it("allows only local asset paths in resolveApiAssetUrl and rejects external URLs", () => {
    expect(resolveApiAssetUrl("/favicon.ico")).toBe("/favicon.ico");
    expect(resolveApiAssetUrl("/login-bg.jpg")).toBe("/login-bg.jpg");
    expect(
      resolveApiAssetUrl("/configuration/assets/logo-123.png")
    ).toBe("http://localhost:3001/api/v1/configuration/assets/logo-123.png");
    expect(resolveApiAssetUrl("/auth/avatars/avatar-123.webp")).toBe(
      "http://localhost:3001/api/v1/auth/avatars/avatar-123.webp"
    );

    expect(resolveApiAssetUrl("https://evil.example/logo.png")).toBeNull();
    expect(resolveApiAssetUrl("http://evil.example/logo.png")).toBeNull();
    expect(resolveApiAssetUrl("//evil.example/logo.png")).toBeNull();
    expect(resolveApiAssetUrl("javascript:alert(1)")).toBeNull();
    expect(resolveApiAssetUrl("/configuration/../secret.png")).toBeNull();
  });
});
