import createClient from "openapi-fetch";
import { ApiClientError } from "./errors";
import type {
  ApiEnvelope,
  LoginResponse,
  PaginatedEnvelope,
  RefreshResponse,
} from "./types";

const DEFAULT_API_URL = "http://localhost:3001/api/v1";

export function getApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
}

const LOCAL_ASSET_PATH_REGEX =
  /^\/(?!\/)[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/;

export function isLocalAssetPath(pathOrUrl: string | null | undefined): boolean {
  if (!pathOrUrl) return false;
  const trimmed = pathOrUrl.trim();
  if (!LOCAL_ASSET_PATH_REGEX.test(trimmed)) {
    return false;
  }
  const segments = trimmed.split("/");
  return !segments.includes(".") && !segments.includes("..");
}

export function resolveApiAssetUrl(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null;
  const trimmed = pathOrUrl.trim();
  if (!isLocalAssetPath(trimmed)) {
    return null;
  }
  if (
    trimmed.startsWith("/configuration/assets/") ||
    trimmed.startsWith("/auth/avatars/")
  ) {
    return `${getApiBaseUrl()}${trimmed}`;
  }
  return trimmed;
}

// In-memory access token only (never localStorage or sessionStorage).
let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/**
 * Typed openapi-fetch client instance for generated OpenAPI paths.
 */
export function createOpenApiClient<Paths extends Record<string, Record<string, unknown>>>() {
  return createClient<Paths>({
    baseUrl: getApiBaseUrl(),
    credentials: "include",
  });
}

function isAuthCredentialEndpoint(path: string): boolean {
  return (
    path.startsWith("/auth/login") ||
    path.startsWith("/auth/refresh") ||
    path.startsWith("/auth/logout") ||
    path.startsWith("/auth/me/password")
  );
}

function isCsrfProtectedEndpoint(path: string): boolean {
  return path.startsWith("/auth/refresh") || path.startsWith("/auth/logout");
}

async function performRefresh(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "fetch",
        },
      });

      if (!response.ok) {
        setAccessToken(null);
        unauthorizedHandler?.();
        return null;
      }

      const payload = (await response.json()) as ApiEnvelope<RefreshResponse>;
      const nextToken = payload.data?.accessToken ?? null;
      setAccessToken(nextToken);
      if (!nextToken) {
        unauthorizedHandler?.();
      }
      return nextToken;
    } catch {
      setAccessToken(null);
      unauthorizedHandler?.();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function refreshAccessToken(): Promise<string | null> {
  return performRefresh();
}

export interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  skipAuthRefresh?: boolean;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${getApiBaseUrl()}${normalizedPath}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

async function rawRequest(
  path: string,
  options: RequestOptions = {},
  retryOnExpired = true
): Promise<Response> {
  const { body, query, headers: customHeaders, skipAuthRefresh, ...init } = options;

  const headers = new Headers(customHeaders);
  if (body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  if (isCsrfProtectedEndpoint(path)) {
    headers.set("X-Requested-With", "fetch");
  }

  const credentials: RequestCredentials = isAuthCredentialEndpoint(path)
    ? "include"
    : init.credentials ?? "include";

  const response = await fetch(buildUrl(path, query), {
    ...init,
    credentials,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401 && retryOnExpired && !skipAuthRefresh && !path.startsWith("/auth/refresh")) {
    let errorBody: unknown = null;
    try {
      errorBody = await response.clone().json();
    } catch {
      // ignore non-JSON 401 body
    }

    const code =
      errorBody && typeof errorBody === "object" && "error" in errorBody
        ? (errorBody as { error?: { code?: string } }).error?.code
        : undefined;

    if (code === "TOKEN_EXPIRED") {
      const nextToken = await performRefresh();
      if (nextToken) {
        const retryHeaders = new Headers(customHeaders);
        if (body !== undefined && !retryHeaders.has("Content-Type")) {
          retryHeaders.set("Content-Type", "application/json");
        }
        retryHeaders.set("Authorization", `Bearer ${nextToken}`);
        if (isCsrfProtectedEndpoint(path)) {
          retryHeaders.set("X-Requested-With", "fetch");
        }

        return fetch(buildUrl(path, query), {
          ...init,
          credentials,
          headers: retryHeaders,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
      }
    }
  }

  return response;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {}
): Promise<ApiEnvelope<T>> {
  const response = await rawRequest(path, options, true);
  const json = await response.json().catch(() => null);

  if (!response.ok) {
    throw ApiClientError.fromBody(response.status, json);
  }

  return json as ApiEnvelope<T>;
}

export async function apiPaginatedRequest<T>(
  path: string,
  options: RequestOptions = {}
): Promise<PaginatedEnvelope<T>> {
  const response = await rawRequest(path, options, true);
  const json = await response.json().catch(() => null);

  if (!response.ok) {
    throw ApiClientError.fromBody(response.status, json);
  }

  return json as PaginatedEnvelope<T>;
}

export async function apiUploadRequest<T>(
  path: string,
  formData: FormData
): Promise<ApiEnvelope<T>> {
  const send = (token: string | null) => {
    const headers = new Headers();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(buildUrl(path), {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });
  };

  let response = await send(accessToken);

  if (response.status === 401) {
    const errJson = await response.clone().json().catch(() => null);
    const code =
      errJson && typeof errJson === "object" && "error" in errJson
        ? (errJson as { error?: { code?: string } }).error?.code
        : undefined;
    if (code === "TOKEN_EXPIRED") {
      const nextToken = await performRefresh();
      if (nextToken) {
        response = await send(nextToken);
      }
    }
  }

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw ApiClientError.fromBody(response.status, json);
  }

  return json as ApiEnvelope<T>;
}

export async function apiDownloadBlob(
  path: string,
  fallbackFilename: string
): Promise<void> {
  const response = await rawRequest(path, { method: "GET" }, true);
  if (!response.ok) {
    const json = await response.json().catch(() => null);
    throw ApiClientError.fromBody(response.status, json);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match?.[1] || fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function loginRequest(
  email: string,
  password: string,
  rememberMe = false
): Promise<ApiEnvelope<LoginResponse>> {
  const res = await apiRequest<LoginResponse>("/auth/login", {
    method: "POST",
    body: { email, password, rememberMe },
    skipAuthRefresh: true,
  });
  setAccessToken(res.data.accessToken);
  return res;
}

export async function logoutRequest(): Promise<void> {
  try {
    await apiRequest<{ success: boolean }>("/auth/logout", {
      method: "POST",
    });
  } catch {
    // Token or session may already be expired/revoked; still clear local state.
  } finally {
    setAccessToken(null);
  }
}
