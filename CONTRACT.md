# System & API Contract

This document is the **single source of truth** between `web/` (Next.js), `api-nest/` (NestJS), `api-laravel/` (Laravel), and the shared database (PostgreSQL or MySQL) defined in [BASE.md](BASE.md).

Both backends MUST implement this exact contract so that only one backend runs at a time (e.g., NestJS on a VPS or Laravel on a VPS / shared hosting) with zero changes required in the frontend or database schema.

---

## 1. Global API Conventions

- **Base Path:** `/api/v1`
- **Content Type:** `application/json; charset=utf-8` (except binary/file download endpoints).
- **JSON Field Naming:** **`camelCase`** for all request bodies, query parameters, and JSON responses across both NestJS and Laravel.
- **Database Naming:** **`snake_case`** for all SQL table names, column names, indexes, and foreign keys.
- **Primary Keys:** **UUID v7** as string (`36` chars) in JSON payloads, generated at the application layer (`uuid` v7 in NestJS, `Str::uuid7()` / `HasVersion7Uuids` in Laravel) for chronological ordering and B-tree index locality in both PostgreSQL and MySQL.
- **Timestamps:** **ISO 8601 UTC** strings in JSON (`YYYY-MM-DDTHH:mm:ss.sssZ`), stored in UTC in the database.
- **Request Tracing:** Every request accepts an optional `X-Request-Id` header. Both backends MUST strictly validate it as a UUID; if missing or invalid, discard it and generate a new UUID v7 (preventing log injection and SQL `UUID` column errors). Every response MUST echo `X-Request-Id` in headers and include `requestId` in `meta`.
- **Operational File Logging:** Both backends write structured logs to `<STORAGE_LOG_PATH>` (default `./storage/logs`, outside any web-accessible `public/` root) with `Authorization`/`Cookie`/`Set-Cookie` headers and secrets redacted, ISO 8601 UTC timestamps, and `requestId` correlation:
  - `app.log`: Concise single-line request/application logs (omitting verbose request/response header dumps).
  - `error.log`: Full error-level logs including complete stack traces.
  - `error.reduced.log`: Single-line human-readable error summaries (`[<ISO_UTC>] <LEVEL> [<context>] req=<requestId> <METHOD> <URL> -> <ErrorType>: <message> (<first_app_frame>)`).
- **Trusted Proxies & Client IP:** Resolve client IP (`audit_logs.ip_address` and rate limiting) only through explicitly configured trusted proxies (`TRUST_PROXY`), never trusting raw unvalidated `X-Forwarded-For` headers.
- **CORS:** Configured via explicit environment allowlist (`CORS_ORIGINS`, never `*`) with `credentials: true` enabled so `HttpOnly` refresh cookies work across decoupled frontend/backend origins, allowing `Authorization`, `Content-Type`, `X-Request-Id`, and `X-Requested-With`.
- **Tenancy Scope:** **Single-tenant** base (no `organization_id` or `tenant_id` scoping in base tables).
- **Localization (`APP_LOCALE`):** Configuration-driven localization supporting **`en`** (default) and **`es`** (second option) via environment configuration (`APP_LOCALE=en|es` on backends; `NEXT_PUBLIC_LOCALE=en|es` on `web/`), with **no runtime UI language switcher**. Machine-readable `error.code` values, JSON field names, and canonical `statuses.code` / permission keys remain invariant across locales; human-readable error/validation messages, localized status labels, and UI copy follow the configured locale.

---

## 2. Standard Response, Pagination & Error Envelopes

### 2.1 Single Resource / Action Response
```json
{
  "data": {},
  "meta": {
    "requestId": "9f1c2e3a-4b5c-6d7e-8f90-123456789abc"
  }
}
```
*Note: Endpoints with no body payload (e.g., `logout` or `delete`) return `200 OK` with `{ "data": { "success": true }, "meta": { "requestId": "..." } }` or `204 No Content` consistently as specified per endpoint below.*

### 2.2 Paginated List Response
- **Standard Query Params:**
  - `page` (integer, default `1`, min `1`)
  - `limit` (integer, default `20`, min `1`, max `100`)
  - `search` (string, optional, max `100` chars; backends MUST escape SQL `LIKE` wildcards `%`, `_`, and `\` before querying)
  - `sortBy` (string, optional, allowlisted per resource)
  - `sortOrder` (`asc` | `desc`, default `desc`)

- **Response Format:**
```json
{
  "data": [],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 142,
    "totalPages": 8,
    "requestId": "9f1c2e3a-4b5c-6d7e-8f90-123456789abc"
  }
}
```

### 2.3 Uniform Error Response
Both NestJS (global `ExceptionFilter`) and Laravel (exception renderer) MUST return this exact shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The given data was invalid.",
    "details": [
      {
        "field": "email",
        "message": "Must be a valid email address"
      }
    ]
  },
  "meta": {
    "statusCode": 422,
    "requestId": "9f1c2e3a-4b5c-6d7e-8f90-123456789abc",
    "timestamp": "2026-11-27T12:00:00.000Z"
  }
}
```

| HTTP Status | `error.code` | When Used |
| :--- | :--- | :--- |
| `400` | `BAD_REQUEST` | Malformed JSON, invalid query syntax |
| `401` | `UNAUTHORIZED` | Missing/invalid credentials or token |
| `401` | `TOKEN_EXPIRED` | Expired JWT access token (triggers refresh on client) |
| `403` | `FORBIDDEN` | Authenticated user lacks required permission or account is inactive |
| `404` | `NOT_FOUND` | Resource does not exist |
| `409` | `CONFLICT` | Duplicate unique field (e.g., email, role name) or state conflict |
| `422` | `VALIDATION_ERROR` | DTO / FormRequest field validation failed |
| `429` | `RATE_LIMITED` | Too many requests |
| `500` | `INTERNAL_ERROR` | Unhandled server error (never leak stack traces in production) |

---

## 3. Authentication & Session Contract

- **Mechanism:** Hybrid **Bearer JWT Access Token** (`Authorization: Bearer <accessToken>` in JSON response) + **Opaque Refresh Token in an `HttpOnly` Cookie**, persisted as a SHA-256 hash in `refresh_tokens`.
- **Why:** Prevents XSS JavaScript access to long-lived refresh tokens, keeps API mutations CSRF-safe via `Authorization: Bearer` headers, and requires no server session state or Redis dependency on shared hosting.
- **JWT Signing & Validation Rules:**
  - Algorithm pinned explicitly to **`HS256`** with a minimum 32-byte (`256-bit`) `JWT_SECRET` (never accept `none` or unpinned `alg` headers).
  - Both backends MUST validate `iss` (`JWT_ISSUER`), `aud` (`JWT_AUDIENCE`), `exp`, and `tv` (`token_version`).
- **Refresh Cookie Attributes & CSRF Defense:**
  - Name: `refresh_token` (or `REFRESH_COOKIE_NAME`)
  - Flags: `HttpOnly`, `Secure` (enabled in HTTPS/production), `Path=/api/v1/auth`
  - `SameSite`: `Lax` when frontend and API share a site/proxy; `None` (+ `Secure`) when hosted on separate origins (`COOKIE_SAMESITE` env-configurable).
  - **CSRF Guard on Cookie Endpoints:** `POST /api/v1/auth/refresh` and `POST /api/v1/auth/logout` MUST verify that `Origin` (or fallback `Referer`) matches `CORS_ORIGINS` **and** require a custom non-simple header (`X-Requested-With: fetch`) so browsers enforce CORS preflight.
- **Token Lifetimes (configurable via `configurations` table):**
  - Access Token TTL (`security.access_token_ttl`): `15m` (`900` seconds default)
  - Refresh Token TTL (`security.refresh_token_ttl`): `7d` (`604800` seconds default)
- **JWT Payload Claims (both backends MUST produce & verify the same structure):**
  ```json
  {
    "sub": "user-uuid-v7",
    "email": "admin@example.com",
    "jti": "token-uuid-v7",
    "tv": 1,
    "iss": "app-api",
    "aud": "app-web",
    "iat": 1764244800,
    "exp": 1764245700
  }
  ```
- **Immediate Access Token Revocation (`token_version`):**
  - `users.token_version` increments on password change, user suspension/deactivation, soft-delete, and logout (invalidating active access tokens immediately on DB-checked protected routes).
- **Refresh Token Rotation & Reuse Detection:**
  - Each `POST /api/v1/auth/refresh` reads `refresh_token` from the cookie, revokes it (`revoked_at = NOW()`), links `replaced_by_id`, sets a new `refresh_token` cookie, and returns a new `accessToken` in JSON.
  - If an already-revoked refresh token is submitted again, revoke all active tokens in the same `family_id`, clear the cookie, and log an `AUTH_TOKEN_REUSE_DETECTED` audit event.
- **Permissions Resolution:**
  - Permissions are **not** trusted from JWT claims. Backends resolve active user roles/permissions from DB (filtering `users.deleted_at IS NULL`, `status = 'active'`, and `payload.tv === user.token_version`) on protected routes, and expose them via `GET /api/v1/auth/me`.

---

## 4. Shared Database Schema (PostgreSQL & MySQL Portable)

### 4.1 Portable Column Type Mapping

| Logical Type | PostgreSQL | MySQL 8+ |
| :--- | :--- | :--- |
| `UUID` (v7) | `UUID` | `CHAR(36)` |
| `STRING(n)` | `VARCHAR(n)` | `VARCHAR(n)` |
| `TEXT` | `TEXT` | `TEXT` |
| `BOOLEAN` | `BOOLEAN` | `TINYINT(1)` |
| `INT` | `INTEGER` | `INT` |
| `JSON` | `JSONB` | `JSON` |
| `TIMESTAMP` | `TIMESTAMPTZ` | `DATETIME(3)` |

- **Parallel Migrations:** Both `api-nest/` and `api-laravel/` maintain their own independent migrations that MUST produce the exact same table names, column names, types, constraints, and indexes defined below.
- **Password Hashing & Policy:**
  - **`bcrypt`** (cost `10`–`12`), standardized for cross-runtime compatibility (`$2b$` / `$2y$`) between Node.js (`bcrypt`/`bcryptjs`) and PHP (`password_hash`/`Hash`).
  - Enforce password length **`min: 10` characters** and **`max: 72` UTF-8 bytes** (preventing silent `bcrypt` truncation beyond 72 bytes) on user creation and password changes.
  - On `POST /api/v1/auth/login`, execute a dummy `bcrypt` comparison when the email is not found to prevent timing-based user enumeration.
- **Centralized Statuses Rule:**
  - All stateful tables (`users`, `clients`, `report_exports`) store `status_id` (`UUID`, NOT NULL, FK -> `statuses.id` ON DELETE RESTRICT) rather than free-form status strings.
  - In API request/response JSON payloads, `status` continues to be represented as the canonical `statuses.code` string (e.g., `"active"`, `"pending"`), validated against `statuses` rows matching that resource's `entity_type`. Clients fetch available status metadata via `GET /api/v1/statuses`.
- **Soft-Deletion Policy:**
  - **`users` and `clients`** use soft-deletion (`deleted_at`).
  - Soft-deleted users and clients are **completely hidden from the API** (DB-only archival; no `?includeDeleted` parameter and no restore endpoints). All queries, logins, and token refreshes MUST filter `deleted_at IS NULL`.
  - When soft-deleting a user or client, **liberate the email** by overriding `email` with `<original_email>.delete.<epoch_ms>` (truncating the local prefix only if needed to stay within `255` chars so repeated create/delete cycles never collide). For `users`, also revoke all active `refresh_tokens` and increment `token_version`. The original email remains preserved in `audit_logs.changes.before.email`.
  - `roles` are hard-deleted (only when `is_system = false` and no active users are assigned); `statuses` and `permissions` are seeded reference tables; `audit_logs` are strictly append-only.

### 4.2 Core Tables

#### `statuses`
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `entity_type` | `STRING(50)` | NOT NULL (`user`, `client`, `report_export`) |
| `code` | `STRING(40)` | NOT NULL (e.g., `active`, `inactive`, `pending`) |
| `label` | `STRING(100)` | NOT NULL |
| `description` | `STRING(255)` | NULL |
| `sort_order` | `INT` | NOT NULL, default `0` |
| `is_default` | `BOOLEAN` | NOT NULL, default `false` |
| `created_at` | `TIMESTAMP` | NOT NULL |
| `updated_at` | `TIMESTAMP` | NOT NULL |

*Constraint: Composite UNIQUE `(entity_type, code)`.*

#### `users`
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `email` | `STRING(255)` | NOT NULL, UNIQUE |
| `password_hash` | `STRING(255)` | NOT NULL |
| `first_name` | `STRING(100)` | NOT NULL |
| `last_name` | `STRING(100)` | NOT NULL |
| `avatar_url` | `STRING(512)` | NULL |
| `status_id` | `UUID` | NOT NULL, FK -> `statuses.id` ON DELETE RESTRICT, INDEX |
| `token_version` | `INT` | NOT NULL, default `1` |
| `last_login_at` | `TIMESTAMP` | NULL |
| `created_at` | `TIMESTAMP` | NOT NULL |
| `updated_at` | `TIMESTAMP` | NOT NULL |
| `deleted_at` | `TIMESTAMP` | NULL (soft delete) |

#### `refresh_tokens`
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `user_id` | `UUID` | NOT NULL, FK -> `users.id` ON DELETE CASCADE |
| `token_hash` | `STRING(64)` | NOT NULL, UNIQUE (SHA-256 hex) |
| `family_id` | `UUID` | NOT NULL, INDEX |
| `expires_at` | `TIMESTAMP` | NOT NULL |
| `revoked_at` | `TIMESTAMP` | NULL |
| `replaced_by_id` | `UUID` | NULL |
| `ip_address` | `STRING(45)` | NULL |
| `user_agent` | `STRING(512)` | NULL |
| `remember_me` | `BOOLEAN` | NOT NULL, default `false` |
| `created_at` | `TIMESTAMP` | NOT NULL |

#### `roles`
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `name` | `STRING(64)` | NOT NULL, UNIQUE (e.g., `super_admin`) |
| `display_name` | `STRING(100)` | NOT NULL |
| `description` | `STRING(255)` | NULL |
| `is_system` | `BOOLEAN` | NOT NULL, default `false` |
| `created_at` | `TIMESTAMP` | NOT NULL |
| `updated_at` | `TIMESTAMP` | NOT NULL |

#### `permissions`
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `key` | `STRING(100)` | NOT NULL, UNIQUE (format: `<module>:<action>`) |
| `module` | `STRING(50)` | NOT NULL |
| `description` | `STRING(255)` | NULL |
| `created_at` | `TIMESTAMP` | NOT NULL |

#### `role_permissions` & `user_roles`
- `role_permissions`: `role_id` (`UUID`, FK -> `roles.id` ON DELETE CASCADE), `permission_id` (`UUID`, FK -> `permissions.id` ON DELETE CASCADE), `created_at` (`TIMESTAMP`). Composite PK `(role_id, permission_id)`.
- `user_roles`: `user_id` (`UUID`, FK -> `users.id` ON DELETE CASCADE), `role_id` (`UUID`, FK -> `roles.id` ON DELETE CASCADE), `created_at` (`TIMESTAMP`). Composite PK `(user_id, role_id)`.

#### `audit_logs` (Append-Only)
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `actor_id` | `UUID` | NULL, FK -> `users.id` ON DELETE SET NULL |
| `action` | `STRING(100)` | NOT NULL, INDEX (e.g., `USER_CREATED`, `AUTH_LOGIN`) |
| `resource_type` | `STRING(100)` | NOT NULL, INDEX (e.g., `user`, `role`, `report_export`) |
| `resource_id` | `STRING(100)` | NULL, INDEX |
| `changes` | `JSON` | NULL (`{ "before": {...}, "after": {...} }`) |
| `metadata` | `JSON` | NULL (extra context) |
| `ip_address` | `STRING(45)` | NULL |
| `user_agent` | `STRING(512)` | NULL |
| `request_id` | `UUID` | NULL, INDEX |
| `created_at` | `TIMESTAMP` | NOT NULL, INDEX |

*Rule: No application endpoint or service method may update or delete rows in `audit_logs`. Sensitive fields (`password`, `passwordHash`, `accessToken`, `refreshToken`) MUST be redacted before persistence.*

#### `report_exports`
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `type` | `STRING(64)` | NOT NULL (e.g., `users_summary`, `audit_logs`) |
| `format` | `STRING(16)` | NOT NULL (`csv`, `xlsx`, `pdf`) |
| `filters` | `JSON` | NULL |
| `status_id` | `UUID` | NOT NULL, FK -> `statuses.id` ON DELETE RESTRICT, INDEX |
| `file_path` | `STRING(512)` | NULL |
| `file_name` | `STRING(255)` | NULL |
| `error_message` | `TEXT` | NULL |
| `requested_by` | `UUID` | NOT NULL, FK -> `users.id` |
| `completed_at` | `TIMESTAMP` | NULL |
| `created_at` | `TIMESTAMP` | NOT NULL |
| `updated_at` | `TIMESTAMP` | NOT NULL |

#### `clients` (Reference CRUD Blueprint)
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `name` | `STRING(150)` | NOT NULL |
| `email` | `STRING(255)` | NOT NULL, UNIQUE |
| `phone` | `STRING(30)` | NULL |
| `company` | `STRING(150)` | NULL |
| `status_id` | `UUID` | NOT NULL, FK -> `statuses.id` ON DELETE RESTRICT, INDEX |
| `notes` | `TEXT` | NULL |
| `created_by` | `UUID` | NULL, FK -> `users.id` ON DELETE SET NULL |
| `created_at` | `TIMESTAMP` | NOT NULL |
| `updated_at` | `TIMESTAMP` | NOT NULL |
| `deleted_at` | `TIMESTAMP` | NULL (soft delete) |

#### `configurations` (DB-Backed System & Branding Config)
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `key` | `STRING(100)` | NOT NULL, UNIQUE (e.g., `site.title`, `site.icon`, `site.logo`) |
| `value` | `TEXT` | NULL |
| `value_type` | `STRING(20)` | NOT NULL, default `'string'` (`string` \| `url` \| `boolean` \| `number` \| `json`) |
| `group` | `STRING(50)` | NOT NULL, default `'general'`, INDEX (e.g., `branding`, `general`) |
| `description` | `STRING(255)` | NULL |
| `is_public` | `BOOLEAN` | NOT NULL, default `false` |
| `updated_by` | `UUID` | NULL, FK -> `users.id` ON DELETE SET NULL |
| `created_at` | `TIMESTAMP` | NOT NULL |
| `updated_at` | `TIMESTAMP` | NOT NULL |

---

## 5. Canonical Statuses, Permission Keys & Seed Data

### 5.1 Canonical Statuses (`statuses` Table)

| `entity_type` | `code` | `label` | `is_default` | `sort_order` |
| :--- | :--- | :--- | :--- | :--- |
| `user` | `active` | `Active` | `true` | `1` |
| `user` | `inactive` | `Inactive` | `false` | `2` |
| `user` | `suspended` | `Suspended` | `false` | `3` |
| `client` | `active` | `Active` | `true` | `1` |
| `client` | `inactive` | `Inactive` | `false` | `2` |
| `report_export` | `pending` | `Pending` | `true` | `1` |
| `report_export` | `processing` | `Processing` | `false` | `2` |
| `report_export` | `completed` | `Completed` | `false` | `3` |
| `report_export` | `failed` | `Failed` | `false` | `4` |

### 5.2 Canonical Permission Keys (`permissions` Table)

Both backends and the frontend share this exact permission registry:

| Key | Module | Grants Access To |
| :--- | :--- | :--- |
| `users:read` | `users` | List and view users |
| `users:create` | `users` | Create users |
| `users:update` | `users` | Update users and assign user roles |
| `users:delete` | `users` | Soft-delete users |
| `roles:read` | `roles` | List/view roles and list permissions |
| `roles:create` | `roles` | Create roles |
| `roles:update` | `roles` | Update roles and role permissions |
| `roles:delete` | `roles` | Delete non-system roles |
| `clients:read` | `clients` | List and view clients |
| `clients:create` | `clients` | Create clients |
| `clients:update` | `clients` | Update clients |
| `clients:delete` | `clients` | Soft-delete clients |
| `audit:read` | `audit` | List and view audit log entries |
| `reports:read` | `reports` | View report summaries and export statuses |
| `reports:export` | `reports` | Request and download report exports |
| `configuration:read` | `configuration` | View system and branding configuration entries |
| `configuration:update` | `configuration` | Update system and branding configuration entries |

**Initial Idempotent Seed:**
- Seed all 9 canonical `statuses` rows first (so foreign keys exist for users/clients/exports).
- Seed all 17 canonical `permissions` rows.
- `super_admin` role (`is_system = true`) assigned all permissions above.
- `admin` role (`is_system = false`) assigned all permissions above (cannot create/assign/modify/delete `super_admin` users or the `super_admin` role).
- `viewer` role (`is_system = false`) assigned read-only permissions (`clients:read`, `reports:read`) for non-admin user testing.
- Seed canonical `configurations` rows (`group = 'branding'`, `is_public = true`):
  - `site.title` (`value_type = 'string'`, default `'Project Base'`)
  - `site.subtitle` (`value_type = 'string'`, default `'Admin Console'`)
  - `site.icon` (`value_type = 'url'`, default `'/favicon.ico'`)
  - `site.logo` (`value_type = 'url'`, default `null`)
- Default super admin user configured via env (`SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD`) assigned `super_admin` and `user` `active` `status_id`.
- Default standard admin user configured via env (`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, skipped if `SEED_ADMIN_EMAIL` matches `SEED_SUPER_ADMIN_EMAIL`) assigned `admin` and `user` `active` `status_id`.

---

## 6. API Endpoints Specification

### 6.1 Health & Lookups
- **`GET /api/v1/health`** *(Public)*
  - `200 OK`:
    - When `HEALTH_DETAILS=false` (production default): `{ "data": { "status": "ok", "timestamp": "2026-11-27T12:00:00.000Z" }, "meta": { "requestId": "..." } }` (avoids framework fingerprinting).
    - When `HEALTH_DETAILS=true` (dev/internal):
    ```json
    {
      "data": {
        "status": "ok",
        "backend": "nest",
        "database": "up",
        "timestamp": "2026-11-27T12:00:00.000Z"
      },
      "meta": { "requestId": "..." }
    }
    ```
    *(`backend` is `"nest"` or `"laravel"`.)*
- **`GET /api/v1/statuses`** *(Authenticated)*
  - Query: `entityType` (`user` | `client` | `report_export`, optional)
  - `200 OK`: `{ "data": [ { "id", "entityType", "code", "label", "description", "sortOrder", "isDefault" } ], "meta": { "requestId": "..." } }`

### 6.2 Auth
- **`POST /api/v1/auth/login`** *(Public, rate-limited)*
  - Request: `{ "email": "string", "password": "string", "rememberMe"?: boolean }` *(Always returns generic `401 UNAUTHORIZED` on failure and runs dummy `bcrypt` when user is missing. When `rememberMe` is `true`, sets a persistent `refresh_token` cookie; when `false`/omitted, sets a session cookie.)*
  - `200 OK` (sets `HttpOnly` `refresh_token` cookie; returns `accessToken` in body):
    ```json
    {
      "data": {
        "accessToken": "...",
        "tokenType": "Bearer",
        "expiresIn": 900,
        "user": {
          "id": "uuid-v7",
          "email": "admin@example.com",
          "firstName": "System",
          "lastName": "Admin",
          "avatarUrl": null,
          "status": "active",
          "lastLoginAt": "2026-11-27T12:00:00.000Z",
          "createdAt": "2026-11-01T09:00:00.000Z",
          "roles": ["super_admin"],
          "permissions": ["users:read", "..."]
        }
      },
      "meta": { "requestId": "..." }
    }
    ```
  - Audit: `AUTH_LOGIN_SUCCESS` or `AUTH_LOGIN_FAILED`.
- **`POST /api/v1/auth/refresh`** *(Public, rate-limited — reads `refresh_token` `HttpOnly` cookie; requires `Origin`/`Referer` allowlist + `X-Requested-With: fetch`)*
  - Request: Empty body (cookie-based).
  - `200 OK` (rotates and sets new `refresh_token` `HttpOnly` cookie): `{ "data": { "accessToken": "...", "tokenType": "Bearer", "expiresIn": 900 }, "meta": { "requestId": "..." } }`
- **`POST /api/v1/auth/logout`** *(Authenticated — reads `refresh_token` cookie; requires `Origin`/`Referer` allowlist + `X-Requested-With: fetch`)*
  - Request: Empty body.
  - `200 OK` (revokes refresh token in DB, increments `users.token_version`, and clears `refresh_token` cookie): `{ "data": { "success": true }, "meta": { "requestId": "..." } }`
  - Audit: `AUTH_LOGOUT`.
- **`GET /api/v1/auth/me`** *(Authenticated)*
  - `200 OK`: `{ "data": { "id", "email", "firstName", "lastName", "avatarUrl", "status", "lastLoginAt", "createdAt", "roles": [...], "permissions": [...] }, "meta": { "requestId": "..." } }`
- **`PATCH /api/v1/auth/me`** *(Authenticated)*
  - Request: `{ "firstName": "string", "lastName": "string" }` *(Trimmed, 1–100 chars each.)*
  - `200 OK`: Updated user object (`GET /api/v1/auth/me` shape).
  - Audit: `AUTH_PROFILE_UPDATED` (with `before` / `after` diff).
- **`PATCH /api/v1/auth/me/email`** *(Authenticated)*
  - Request: `{ "email": "string", "currentPassword": "string" }`
  - Rules: Verifies `currentPassword` (`401 UNAUTHORIZED` if invalid), normalizes email (`trim().toLowerCase()`), and rejects duplicates (`409 CONFLICT` if another user uses the email).
  - `200 OK`: Updated user object (`GET /api/v1/auth/me` shape).
  - Audit: `AUTH_EMAIL_CHANGED` (with `before` / `after` email diff).
- **`GET /api/v1/auth/me/activity`** *(Authenticated)*
  - Query: `page`, `limit` (`max: 100`), `sortOrder` (`desc` default | `asc`)
  - Rule: Scoped strictly to `actor_id = currentUser.id` (no `audit:read` permission required).
  - `200 OK`: Paginated list of `audit_logs` records for the current user (`{ "data": [...], "meta": { "page", "limit", "total", "totalPages", "requestId" } }`).
- **`PATCH /api/v1/auth/me/password`** *(Authenticated)*
  - Request: `{ "currentPassword": "string", "newPassword": "string" }` *(Enforces min 10 chars, max 72 UTF-8 bytes.)*
  - `200 OK` (clears `refresh_token` cookie): `{ "data": { "success": true }, "meta": { "requestId": "..." } }`
  - Side effect: Revoke all existing refresh tokens for the user, increment `users.token_version`, and log `AUTH_PASSWORD_CHANGED`.
- **`POST /api/v1/auth/me/avatar`** *(Authenticated, `multipart/form-data` field `file`)*
  - Validates PNG/JPEG/WebP magic bytes + MIME type (max `2 MB`), resizes/crops to `256×256 px` (`1:1` square), saves with UUID v7 filename in private avatar storage, updates `users.avatar_url` to `/auth/avatars/<filename>`, and logs `AUTH_AVATAR_UPDATED`.
  - `200 OK`: `{ "data": { "avatarUrl": "/auth/avatars/..." }, "meta": { "requestId": "..." } }`
- **`DELETE /api/v1/auth/me/avatar`** *(Authenticated)*
  - Clears `users.avatar_url` (`null`) and logs `AUTH_AVATAR_UPDATED`.
  - `200 OK`: `{ "data": { "success": true }, "meta": { "requestId": "..." } }`
- **`GET /api/v1/auth/avatars/:filename`** *(Public)*
  - Validates filename (`^[a-z0-9-]+\.(png|jpg|jpeg|webp)$`) with canonical path containment and streams the image with `X-Content-Type-Options: nosniff`.

### 6.3 Users Module
All routes require authentication and strictly filter out soft-deleted users (`deleted_at IS NULL`). `passwordHash` MUST NEVER be returned.

- **`GET /api/v1/users`** (`users:read`)
  - Query: `page`, `limit`, `search` (matches email/firstName/lastName), `status`, `roleId`, `sortBy` (`createdAt`, `email`, `firstName`, `status`), `sortOrder`
  - `200 OK`: Paginated list of active/non-deleted user objects (including `roles: [{ id, name, displayName }]`).
- **`GET /api/v1/users/:id`** (`users:read`)
  - `200 OK`: Single user object with `roles` (`404 NOT_FOUND` if soft-deleted).
- **`POST /api/v1/users`** (`users:create`)
  - Request: `{ "email", "password", "firstName", "lastName", "status"?: "active" | "inactive", "roleIds"?: ["uuid"] }`
  - Rules: Password enforces min `10` chars / max `72` bytes. Privilege-escalation guard: caller cannot assign `super_admin` unless caller holds `super_admin`, nor assign any role containing permissions the caller does not hold (`403 FORBIDDEN`).
  - `201 Created`: Created user object.
  - Audit: `USER_CREATED`.
- **`PATCH /api/v1/users/:id`** (`users:update`)
  - Request: `{ "firstName"?, "lastName"?, "status"? }`
  - Rules: Reject (`403 FORBIDDEN`) if actor without `super_admin` attempts to modify a `super_admin` user. Reject (`403 FORBIDDEN` or `409 CONFLICT`) if actor attempts to change their own `status`. When changing a user's `status` to `inactive` or `suspended`, revoke all active `refresh_tokens` and increment `token_version`.
  - `200 OK`: Updated user object.
  - Audit: `USER_UPDATED` (with `before` / `after` diff).
- **`PUT /api/v1/users/:id/roles`** (`users:update`)
  - Request: `{ "roleIds": ["uuid"] }`
  - Rules: Reject (`403 FORBIDDEN`) if actor without `super_admin` attempts to modify a `super_admin` user. Reject self-role modification (`403 FORBIDDEN` or `409 CONFLICT`). Privilege-escalation guard: caller cannot assign `super_admin` or roles with permissions outside caller's own permissions (`403 FORBIDDEN`).
  - `200 OK`: Updated user object with `roles`.
  - Audit: `USER_ROLES_UPDATED`.
- **`DELETE /api/v1/users/:id`** (`users:delete`)
  - Rule: Reject (`403 FORBIDDEN`) if actor without `super_admin` attempts to delete a `super_admin` user. Soft-delete (`deleted_at = NOW()`), overwrite `email` to `<email>.delete.<epoch_ms>` to liberate the original email, revoke all active `refresh_tokens`, increment `token_version`, and reject (`409 CONFLICT` or `400 BAD_REQUEST`) if actor tries to delete themselves.
  - `200 OK`: `{ "data": { "success": true }, "meta": { "requestId": "..." } }`
  - Audit: `USER_DELETED` (preserves original email in `changes.before.email`).

### 6.4 Roles & Permissions Module (RBAC)
- **`GET /api/v1/permissions`** (`roles:read`)
  - `200 OK`: `{ "data": [ { "id", "key", "module", "description" } ], "meta": { "requestId": "..." } }`
- **`GET /api/v1/roles`** (`roles:read`)
  - Query: `page`, `limit`, `search`, `sortBy`, `sortOrder`
  - `200 OK`: Paginated list of roles with `permissions` (or `permissionKeys`).
- **`GET /api/v1/roles/:id`** (`roles:read`)
  - `200 OK`: Role object with `permissions: [{ id, key, module, description }]`.
- **`POST /api/v1/roles`** (`roles:create`)
  - Request: `{ "name", "displayName", "description"?, "permissionIds": ["uuid"] }`
  - Rule: Privilege-escalation guard — caller cannot grant permissions they do not hold (`403 FORBIDDEN`).
  - `201 Created`: Created role object.
  - Audit: `ROLE_CREATED`.
- **`PATCH /api/v1/roles/:id`** (`roles:update`)
  - Request: `{ "displayName"?, "description"?, "permissionIds"?: ["uuid"] }` *(If `isSystem = true`, `name` cannot be renamed and `super_admin` cannot lose core permissions or be modified by a non-`super_admin`. Caller cannot grant permissions they do not hold.)*
  - `200 OK`: Updated role object.
  - Audit: `ROLE_UPDATED`.
- **`DELETE /api/v1/roles/:id`** (`roles:delete`)
  - Rule: Return `409 CONFLICT` if `is_system = true` or if users are currently assigned to the role.
  - `200 OK`: `{ "data": { "success": true }, "meta": { "requestId": "..." } }`
  - Audit: `ROLE_DELETED`.

### 6.5 Clients Module (Reference CRUD Blueprint)
All routes require authentication and strictly filter out soft-deleted clients (`deleted_at IS NULL`).

- **`GET /api/v1/clients`** (`clients:read`)
  - Query: `page`, `limit`, `search` (matches `name`, `email`, `company`), `status` (`active` | `inactive`), `sortBy` (`createdAt`, `name`, `email`, `company`, `status`), `sortOrder`
  - `200 OK`: Paginated list of active/non-deleted client objects including creator summary (`createdBy: { id, email, firstName, lastName } | null`).
- **`GET /api/v1/clients/:id`** (`clients:read`)
  - `200 OK`: Single client object (`404 NOT_FOUND` if missing or soft-deleted).
- **`POST /api/v1/clients`** (`clients:create`)
  - Request: `{ "name", "email", "phone"?, "company"?, "status"?: "active" | "inactive", "notes"? }`
  - `201 Created`: Created client object (`409 CONFLICT` on duplicate email, `422 VALIDATION_ERROR` on unknown `status` code).
  - Audit: `CLIENT_CREATED`.
- **`PATCH /api/v1/clients/:id`** (`clients:update`)
  - Request: `{ "name"?, "email"?, "phone"?, "company"?, "status"?, "notes"? }`
  - `200 OK`: Updated client object (`409 CONFLICT` on duplicate email, `404 NOT_FOUND` if soft-deleted).
  - Audit: `CLIENT_UPDATED` (with `before` / `after` diff).
- **`DELETE /api/v1/clients/:id`** (`clients:delete`)
  - Rule: Soft-delete (`deleted_at = NOW()`), overwrite `email` to `<email>.delete.<epoch_ms>` to liberate the original email.
  - `200 OK`: `{ "data": { "success": true }, "meta": { "requestId": "..." } }`
  - Audit: `CLIENT_DELETED` (preserves original email in `changes.before.email`).

### 6.6 Audit Module (Read-Only)
- **`GET /api/v1/audit-logs`** (`audit:read`)
  - Query: `page`, `limit`, `actorId`, `action`, `resourceType`, `resourceId`, `from` (ISO UTC), `to` (ISO UTC), `sortOrder` (`desc` default)
  - `200 OK`: Paginated list of audit log entries including actor summary (`actor: { id, email, firstName, lastName } | null`).
- **`GET /api/v1/audit-logs/:id`** (`audit:read`)
  - `200 OK`: Single audit log entry.

### 6.7 Reports & Exports Module
- **`GET /api/v1/reports/summary`** (`reports:read`)
  - Query: `from` (ISO UTC), `to` (ISO UTC) — enforce maximum range (`reports.max_days` in `configurations`, e.g., `90` days; return `422 VALIDATION_ERROR` if exceeded).
  - `200 OK`:
    ```json
    {
      "data": {
        "range": { "from": "...", "to": "..." },
        "users": { "total": 50, "active": 45, "inactive": 3, "suspended": 2 },
        "audit": {
          "totalEvents": 320,
          "byAction": [{ "action": "AUTH_LOGIN_SUCCESS", "count": 120 }],
          "byDay": [{ "date": "2026-11-27", "count": 42 }]
        }
      },
      "meta": { "requestId": "..." }
    }
    ```
- **`GET /api/v1/reports/exports`** (`reports:read`)
  - Query: `page`, `limit`, `type`, `status`, `sortOrder`
  - Rule: Scoped strictly to `requested_by = currentUser.id` (prevents IDOR across users' exports).
  - `200 OK`: Paginated list of `report_exports` records.
- **`POST /api/v1/reports/exports`** (`reports:export`, rate-limited)
  - Request: `{ "type": "users_summary" | "audit_logs", "format": "csv" | "xlsx" | "pdf", "filters"?: {} }`
  - Security rules:
    - Cross-module permission check: `users_summary` also requires `users:read`; `audit_logs` also requires `audit:read` (`403 FORBIDDEN` otherwise).
    - Date filters enforce `reports.max_days` (with date-only bounds interpreted in `general.timezone`), and exports stream/chunk up to `reports.max_rows`.
    - CSV/XLSX writers MUST neutralize formula injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`).
    - PDF generators MUST HTML-escape all dynamic fields and disable remote URL fetching (`isRemoteEnabled = false`).
  - `202 Accepted`: `{ "data": { "id", "type", "format", "status": "pending", "createdAt", ... }, "meta": { "requestId": "..." } }`
  - *Execution note:* NestJS dispatches via BullMQ/Redis (VPS); Laravel dispatches via Redis queue (VPS) or `database` queue / sync fallback (shared hosting). Both update `report_exports` in SQL so the frontend polling flow is identical.
  - Audit: `REPORT_EXPORT_REQUESTED`.
- **`GET /api/v1/reports/exports/:id`** (`reports:read`)
  - Rule: Requires `requested_by === currentUser.id` (`404 NOT_FOUND` or `403 FORBIDDEN` otherwise).
  - `200 OK`: Single `report_exports` record.
- **`GET /api/v1/reports/exports/:id/download`** (`reports:export`)
  - Rules: Requires `requested_by === currentUser.id`, `status === "completed"` (otherwise `409 CONFLICT`), files stored strictly outside web-accessible `public/` roots (`STORAGE_EXPORT_PATH`), and canonical path verified inside `STORAGE_EXPORT_PATH` before streaming.
  - `200 OK`: Binary file stream with `Content-Type` and `Content-Disposition: attachment; filename="..."`.
  - Audit: `REPORT_EXPORT_DOWNLOADED`.

### 6.8 Configuration Module
Stores application, branding, general/regional, system, security, legal, and report settings in the `configurations` table (`branding`: `site.title`, `site.subtitle`, `site.icon`, `site.logo`, `site.login_image`; `general`: `general.timezone`, `general.date_format`, `general.default_page_size`; `system`: `system.maintenance_mode`, `system.maintenance_message`; `security`: `security.password_min_length`, `security.login_rate_limit`, `security.access_token_ttl`, `security.refresh_token_ttl`; `legal`: `legal.terms_of_service`, `legal.privacy_policy`; `reports`: `reports.max_days`, `reports.max_rows`).

- **`GET /api/v1/configuration/public`** *(Public)*
  - Returns only entries where `is_public = true` so unauthenticated screens (`/login`, document `<title>`, favicon, maintenance banner, timezone/date format, and sidebar branding) can load safely without exposing private settings.
  - `200 OK`: `{ "data": { "siteTitle": "Project Base", "siteSubtitle": "Admin Console", "siteIcon": "/favicon.ico", "siteLogo": null, "generalTimezone": "UTC", "generalDateFormat": "YYYY-MM-DD", "generalDefaultPageSize": "20", "systemMaintenanceMode": "false", ... }, "meta": { "requestId": "..." } }` *(plus any additional public keys)*
- **`GET /api/v1/configuration`** (`configuration:read`)
  - Query: `group` (string, optional)
  - `200 OK`: `{ "data": [ { "id", "key", "value", "valueType", "group", "description", "isPublic", "updatedBy", "updatedAt" } ], "meta": { "requestId": "..." } }`
- **`PUT /api/v1/configuration`** (`configuration:update`)
  - Request: `{ "entries": [ { "key": "site.title", "value": "Acme Portal" } ] }`
  - Rules:
    - Unknown `key` returns `422 VALIDATION_ERROR`.
    - Values are validated against `value_type`: `url` values (such as `site.icon`, `site.logo`, and `site.login_image`) MUST be `null`/empty or a safe local `/`-rooted asset path (rejecting external `http://` / `https://` URLs, protocol-relative `//` paths, `..` traversal, and `javascript:`, `vbscript:`, or `data:` XSS schemes with `422 VALIDATION_ERROR`).
  - `200 OK`: Updated list of affected configuration entries.
  - Audit: `CONFIGURATION_UPDATED` (with `before` / `after` diff).
- **`POST /api/v1/configuration/logo`** (`configuration:update`, `multipart/form-data` field `file`)
  - Validates MIME/extension (`image/png`, `image/jpeg`, `image/webp`; max `2 MB`), resizes proportionally to fit within `512×512 px` (without upscaling), saves with UUID v7 filename in private branding storage, updates `site.logo` to `/configuration/assets/<filename>`, and logs `CONFIGURATION_UPDATED`.
- **`POST /api/v1/configuration/icon`** (`configuration:update`, `multipart/form-data` field `file`)
  - Validates MIME/extension (`image/png`, `image/jpeg`, `image/webp`; max `2 MB`), resizes/crops to `64×64 px` (`1:1` square), saves with UUID v7 filename in private branding storage, updates `site.icon` to `/configuration/assets/<filename>`, and logs `CONFIGURATION_UPDATED`.
- **`POST /api/v1/configuration/login-image`** (`configuration:update`, `multipart/form-data` field `file`)
  - Validates MIME/extension (`image/png`, `image/jpeg`, `image/webp`; max `2 MB`), resizes proportionally to fit within `1200×1200 px` (without upscaling), saves with UUID v7 filename in private branding storage, updates `site.login_image` to `/configuration/assets/<filename>`, and logs `CONFIGURATION_UPDATED`.
- **`GET /api/v1/configuration/assets/:filename`** *(Public)*
  - Validates filename (`^[a-z0-9-]+\.(png|jpg|jpeg|webp)$`) with canonical path containment and streams the image with `X-Content-Type-Options: nosniff`.

---

## 7. Parity & Verification Rules

1. **OpenAPI Documentation:**
   - When `SWAGGER_ENABLED=true` (non-production default; `false` in production), `api-nest` and `api-laravel` serve matching OpenAPI JSON at `/api/docs-json` (Swagger UI at `/api/docs`).
   - `web/` generates its TypeScript client/types from this OpenAPI spec.
2. **Contract Test Suite:**
   - A single HTTP/REST contract test suite (configured via `API_BASE_URL`) MUST pass against both `api-nest` and `api-laravel`:
     - Identical status codes, `error.code`, UUID v7 IDs, and envelope keys
     - Auth login (`HttpOnly` `refresh_token` cookie + Bearer `accessToken`), CSRF guard (`X-Requested-With` / `Origin`) on `/refresh` & `/logout`, refresh rotation, reuse detection, `token_version` invalidation, and `401 TOKEN_EXPIRED`
     - Permission enforcement (`403 FORBIDDEN`), subset/self-escalation blocks on users & roles, and cross-module permission + ownership (`requested_by`) checks on exports
     - `statuses` lookup (`GET /api/v1/statuses`) and invalid status validation (`422 VALIDATION_ERROR`)
     - Soft-delete hiding (`404` after delete, email liberation `.delete.<epoch_ms>` allowing re-creation) on both `users` and `clients`
     - Clients CRUD (`409 CONFLICT` on duplicate email, pagination/search/status filters, audit diff)
     - `X-Request-Id` invalid-UUID rejection/regeneration, `LIKE` wildcard escaping, and `audit_logs` creation + redaction
     - Report summary range limits and export lifecycle (including formula-injection neutralization)
3. **Isolated Test Database Strategy:**
   - Unit tests run strictly in memory without database access.
   - Backend E2E/feature test suites MUST load a dedicated test environment file (`.env.test` / `.env.testing`, falling back to `.env.test.example` / `.env.testing.example`) targeting an isolated test database (`DB_DATABASE=<db>_test`, e.g., `app_test`) rather than the development database, running sequentially (`fileParallelism: false` / serial feature runs) and resetting/re-seeding canonical tables deterministically per suite. Shell/CI environment variables override the test env file when running against a single ephemeral CI database.
