# Detailed Implementation Plan

This plan executes [BASE.md](BASE.md) against the specification in [CONTRACT.md](CONTRACT.md).
Following the agreed build order: **Phase 0 (Foundation) -> Phase 1 (`api-nest/`) -> Phase 2 (`api-laravel/` + Contract Parity) -> Phase 3 (`web/`) -> Phase 4 (E2E Interchangeability & Docs)**.

---

## Tech Stack & Versions

| Layer | Technology | Version / Constraint | Notes |
| :--- | :--- | :--- | :--- |
| **Runtime (Node)** | Node.js / npm | `24.12.0` / `11.6.2` | Active local runtime for `api-nest/`, `web/`, `common-tests/` |
| **Runtime (PHP)** | PHP / Composer | `8.4.12` / `2.10.2` | Active local runtime for `api-laravel/` |
| **Database (Default)** | PostgreSQL | `18.2` (local) / `16-alpine` (Docker) | Portable schema in [CONTRACT.md](CONTRACT.md) |
| **Database (Alt)** | MySQL | `8.4.3` (local) / `8.4` (Docker) | `utf8mb4` / `utf8mb4_unicode_ci` |
| **Cache / Queue** | Redis | `8.10.2` (local) / `7-alpine` (Docker) | Required for `api-nest/` BullMQ; optional for `api-laravel/` |
| **Backend A (`api-nest/`)** | NestJS | `^12.0.2` (ESM, strict TS) | Installed in [api-nest/package.json](api-nest/package.json) |
| | TypeScript | `^6.0.2` | `module: nodenext` |
| | TypeORM | `^1.1.3` (`@nestjs/typeorm ^12.0.3`) | Drivers: `pg ^8.23.1`, `mysql2 ^3.24.6` |
| | Validation / Config | `zod ^4.6.7`, `class-validator ^0.15.1` | `@nestjs/config ^12.1.1`, `class-transformer ^0.5.1` |
| | Auth / Security | `@nestjs/jwt ^12.0.5`, `bcrypt ^6.0.0` | `passport ^0.7.0`, `helmet ^8.3.0`, `@nestjs/throttler ^6.8.0` |
| | Queues / Exports / Docs | `bullmq ^6.7.10`, `exceljs ^4.4.0`, `pdfkit ^0.21.0` | `@nestjs/swagger ^12.1.3`, `nestjs-pino ^5.3.2`, `uuid ^14.0.3` |
| | Testing / Lint | `vitest ^4.1.2`, `supertest ^7.0.0`, `oxlint ^1.58.0` | `vite ^8.0.0` |
| **Backend B (`api-laravel/`)** | Laravel | Latest compatible with PHP `8.4` | Pinned in `api-laravel/composer.json` during Phase 2.1 |
| **Frontend (`web/`)** | Next.js / React | Latest compatible with Node `24` | Pinned in `web/package.json` during Phase 3.1 |

---

## Phase 0 — Workspace & Shared Foundation

- [x] **0.1 Verify Root Flat Layout**
  - Confirm root structure:
    ```text
    <project-root>/
    ├── api-nest/          # NestJS (official skeleton)
    ├── api-laravel/       # Laravel (official skeleton)
    ├── web/               # Next.js (official skeleton)
    ├── common-tests/      # Shared API testing assets
    │   ├── collection/    # Shared OpenCollection YAML API collection (updated every phase)
    │   └── contract/      # Shared REST contract parity test suite
    ├── docker-compose.yml # Optional local Postgres / MySQL / Redis
    ├── .env.example       # Shared environment contract template
    ├── BASE.md
    ├── CONTRACT.md
    └── PLAN.md
    ```
- [x] **0.2 Local Database & Cache Environment**
  - Configure either Laragon local services (MySQL/PostgreSQL) or a root `docker-compose.yml` providing:
    - `postgres` (default) and/or `mysql` (`8.x`) with both `<DB_DATABASE>` (dev, e.g., `app`) and `<DB_DATABASE>_test` (isolated E2E/feature test DB, e.g., `app_test`)
    - `redis` (for `api-nest/` BullMQ and optional `api-laravel/` VPS queues)
- [x] **0.3 Define Shared Environment Contract**
  - Standardize common `.env` concepts across backends:
    - `APP_NAME`, `APP_SLUG`, `COMPOSE_PROJECT_NAME`, `APP_LOCALE=en` (`en` | `es`), `APP_PORT`, `DB_CONNECTION` (`postgres` | `mysql`), `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` (with separate `.env.test` / `.env.testing` pointing `DB_DATABASE` to `<DB_DATABASE>_test`)
    - `JWT_ALGORITHM=HS256`, `JWT_SECRET` (>=32-byte random secret), `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_ACCESS_TTL=900`, `JWT_REFRESH_TTL=604800`
    - `REFRESH_COOKIE_NAME=refresh_token`, `COOKIE_SECURE`, `COOKIE_SAMESITE` (`lax` | `none`)
    - `CORS_ORIGINS` (explicit origin allowlist, `credentials: true`), `TRUST_PROXY` (explicit proxy CIDR/IPs)
    - `SWAGGER_ENABLED=false` (true in local dev), `HEALTH_DETAILS=false` (true in local dev)
    - `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`
    - `STORAGE_LOG_PATH=./storage/logs`, `STORAGE_EXPORT_PATH` (private non-public directories), `REPORT_MAX_DAYS=90`, `REPORT_MAX_ROWS=50000`

---

## Phase 1 — Backend A: NestJS (`api-nest/`)

### 1.1 Scaffold & Core Infrastructure
- [x] Scaffold official skeleton: `nest new api-nest` (`npm` or `pnpm`, TypeScript strict mode).
- [x] Install core dependencies:
  - Config & validation: `@nestjs/config`, `class-validator`, `class-transformer`, `zod` (env validation)
  - Database: `@nestjs/typeorm` + `typeorm` + `pg` + `mysql2` (or Prisma; TypeORM recommended here for clean dual Postgres/MySQL entity portability)
  - Auth & security: `@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt`, `bcrypt`, `cookie-parser`, `helmet`, `@nestjs/throttler`
  - Docs, logging & IDs: `@nestjs/swagger`, `nestjs-pino`, `pino-http`, `uuid` (v7 via `uuidv7()`)
  - Queues & exports: `@nestjs/bullmq`, `bullmq`, `ioredis`, `exceljs`, `pdfkit` (or similar lightweight CSV/XLSX/PDF writers)
- [x] Implement cross-cutting infrastructure (`src/common/`):
  - Env validation schema failing fast on startup (including minimum 32-byte `JWT_SECRET`).
  - `TRUST_PROXY` configuration, Request ID middleware (validate `X-Request-Id` as UUID; regenerate UUID v7 if invalid/missing, attach to logger, echo in header), and concise file logging (`STORAGE_LOG_PATH`: `app.log`, `error.log`, and 1-line `error.reduced.log`; silent when `APP_ENV=test`).
  - Global `ValidationPipe` (`whitelist: true`, `transform: true`, `errorHttpStatusCode: 422`) formatting DTO errors into `CONTRACT.md` `VALIDATION_ERROR` `details[]`, localized via `APP_LOCALE` (`en` default, `es` second option).
  - Global `HttpExceptionFilter` mapping all exceptions (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`) to `{ error: { code, message, details }, meta: { statusCode, requestId, timestamp } }` without leaking stack traces, with localized messages via `APP_LOCALE`.
  - Response interceptor wrapping `{ data, meta: { requestId, ... } }` and search wildcard escaping helper (`%`, `_`, `\`).
  - CORS enabled with `origin: CORS_ORIGINS.split(',')` and `credentials: true`.
  - Swagger gated by `SWAGGER_ENABLED=true` at `/api/docs` and `/api/docs-json`.
- [x] Implement Health & Lookups:
  - `GET /api/v1/health` (minimal `{ status, timestamp }` when `HEALTH_DETAILS=false`; DB check + `backend: "nest"` when `HEALTH_DETAILS=true`).
  - `GET /api/v1/statuses` (endpoint + `entityType` validation wired; table created in 1.2 and `JwtAuthGuard` applied in 1.3).

### 1.2 Parallel Migrations & Seeding (`api-nest/`)
- [x] Configure TypeORM migrations (`src/database/migrations/`) supporting both PostgreSQL (`UUID`, `JSONB`, `TIMESTAMPTZ`, `BOOLEAN`, `INTEGER`) and MySQL (`CHAR(36)`, `JSON`, `DATETIME(3)`, `TINYINT(1)`, `INT`).
- [x] Create migrations for all 10 canonical tables in [CONTRACT.md](CONTRACT.md) (`statuses` first so `status_id` FKs resolve cleanly):
  1. `statuses`
  2. `users` (including `token_version`)
  3. `refresh_tokens`
  4. `roles`
  5. `permissions`
  6. `role_permissions`
  7. `user_roles`
  8. `clients`
  9. `audit_logs`
  10. `report_exports`
- [x] Create idempotent CLI seeder (`npm run seed`):
  - Upsert all 9 canonical `statuses` (`user`, `client`, `report_export`) first.
  - Upsert all 15 canonical permissions (`users:*`, `roles:*`, `clients:*`, `audit:read`, `reports:*`).
  - Upsert `super_admin` role (`is_system = true`, all permissions) and `viewer` role (`is_system = false`, `clients:read` + `reports:read`).
  - Upsert initial admin user (`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` hashed with `bcrypt` cost `10`–`12`, UUID v7, `user` `active` `status_id`) assigned `super_admin`.

### 1.3 Auth & Session Module (`src/modules/auth/`)
- [x] `JwtStrategy` pinning `algorithms: ['HS256']`, verifying `iss`/`aud`, checking `deleted_at IS NULL`, active status, and `payload.tv === user.token_version`, and throwing `401 TOKEN_EXPIRED` vs `401 UNAUTHORIZED`.
- [x] Refresh token repository/service + `CsrfOriginGuard` (`Origin`/`Referer` allowlist + `X-Requested-With: fetch` on `/refresh` & `/logout`):
  - Generate opaque random token, store SHA-256 `token_hash` with `family_id` (UUID v7).
  - Set `HttpOnly` cookie (`Path=/api/v1/auth`, `Secure`, `SameSite`).
  - Implement rotation (`revoked_at`, `replaced_by_id`) and reuse detection (revoke entire `family_id`, clear cookie, record `AUTH_TOKEN_REUSE_DETECTED` in `audit_logs`).
- [x] Endpoints:
  - `POST /api/v1/auth/login` (throttled, dummy `bcrypt` on missing user, logs `AUTH_LOGIN_SUCCESS` / `AUTH_LOGIN_FAILED`)
  - `POST /api/v1/auth/refresh` (throttled + CSRF guard)
  - `POST /api/v1/auth/logout` (CSRF guard, increments `token_version`, logs `AUTH_LOGOUT`, clears cookie)
  - `GET /api/v1/auth/me` (returns user + `avatarUrl` + resolved `roles[]` + `permissions[]`)
  - `PATCH /api/v1/auth/me/password` (enforces min 10 / max 72-byte password policy, verifies `currentPassword`, updates `bcrypt` hash, revokes all user refresh tokens, increments `token_version`, clears cookie, logs `AUTH_PASSWORD_CHANGED`)
  - `POST /api/v1/auth/me/avatar`, `DELETE /api/v1/auth/me/avatar`, and `GET /api/v1/auth/avatars/:filename` (PNG/JPEG/WebP magic-byte + 2 MB check, `avatar_url` column migration, `AUTH_AVATAR_UPDATED` audit)

### 1.4 RBAC & Users Modules (`src/modules/roles/`, `src/modules/users/`)
- [x] `@RequirePermissions(...keys)` decorator + `PermissionsGuard` (global `APP_GUARD` after `JwtAuthGuard`, querying DB roles/permissions for `users.deleted_at IS NULL`).
- [x] Roles & Permissions endpoints:
  - `GET /api/v1/permissions` (`roles:read`)
  - `GET /api/v1/roles`, `GET /api/v1/roles/:id` (`roles:read`)
  - `POST /api/v1/roles` (`roles:create`, enforce permission-subset escalation check, audit `ROLE_CREATED`)
  - `PATCH /api/v1/roles/:id` (`roles:update`, enforce permission-subset escalation check, protect `is_system` `name` & `super_admin`, audit `ROLE_UPDATED`)
  - `DELETE /api/v1/roles/:id` (`roles:delete`, return `409 CONFLICT` if `is_system` or assigned to active users, audit `ROLE_DELETED`)
- [x] Users endpoints (strictly filter `deleted_at IS NULL` everywhere):
  - `GET /api/v1/users` (`users:read`, pagination + `search` with wildcard escaping + `status` + `roleId` + allowlisted `sortBy`)
  - `GET /api/v1/users/:id` (`users:read`)
  - `POST /api/v1/users` (`users:create`, enforce password policy + role/permission subset escalation check, audit `USER_CREATED`)
  - `PATCH /api/v1/users/:id` (`users:update`, block self-status change, revoke `refresh_tokens` + increment `token_version` on `inactive`/`suspended`, audit `USER_UPDATED` with `before`/`after`)
  - `PUT /api/v1/users/:id/roles` (`users:update`, block self-role edit + enforce role/permission subset escalation check, audit `USER_ROLES_UPDATED`)
  - `DELETE /api/v1/users/:id` (`users:delete`):
    - Reject self-deletion (`409 CONFLICT`).
    - Set `deleted_at = NOW()`, overwrite `email` to `<original_email>.delete.<epoch_ms>`, revoke all `refresh_tokens`, increment `token_version`, and record `USER_DELETED` with original email preserved in `changes.before.email`.
- [x] Update `common-tests/collection/` (`Roles & Permissions/` and `Users/` endpoints).

### 1.5 Clients Module (`src/modules/clients/` — Reference CRUD Blueprint)
- [x] Create clean, self-contained module structure (`clients.module.ts`, `clients.controller.ts`, `clients.service.ts`, `entities/client.entity.ts`, `dto/`) intended as the copy-paste template for future domain modules.
- [x] Implement endpoints (`clients:read`, `clients:create`, `clients:update`, `clients:delete`) strictly filtering `deleted_at IS NULL` and resolving `status` code <-> `status_id` (`entity_type = 'client'`):
  - `GET /api/v1/clients` (pagination, `search` across `name`/`email`/`company`, `status` filter, allowlisted `sortBy`, `createdBy` summary)
  - `GET /api/v1/clients/:id` (`404` if soft-deleted), `POST /api/v1/clients` (`409 CONFLICT` on duplicate email), `PATCH /api/v1/clients/:id`
  - `DELETE /api/v1/clients/:id`: soft-delete (`deleted_at = NOW()`) and overwrite `email` to `<original_email>.delete.<epoch_ms>` to liberate the email.
  - Wire `CLIENT_CREATED`, `CLIENT_UPDATED` (`before`/`after` diff), and `CLIENT_DELETED` (preserving original email in `changes.before.email`) into `audit_logs` via `AuditService`.
- [x] Update `common-tests/collection/` (`Clients/` endpoints).

### 1.6 Audit Module (`src/modules/audit/`)
- [x] `AuditService.record(...)`:
  - Generates UUID v7, redacts sensitive keys (`password`, `passwordHash`, `accessToken`, `refreshToken`, `secret`) recursively from `changes`/`metadata`.
  - Attaches `actorId`, `ipAddress`, `userAgent`, `requestId` from request context.
  - Append-only entity (no update/delete methods exposed).
- [x] Endpoints:
  - `GET /api/v1/audit-logs` (`audit:read`, filters: `actorId`, `action`, `resourceType`, `resourceId`, `from`, `to`)
  - `GET /api/v1/audit-logs/:id` (`audit:read`)
- [x] Update `common-tests/collection/` (`Audit/` endpoints).

### 1.7 Reports & Exports Module (`src/modules/reports/`)
- [x] `GET /api/v1/reports/summary` (`reports:read`): enforce `REPORT_MAX_DAYS`, return aggregated counts for active/inactive/suspended users and audit counts grouped by action & day within `[from, to]`.
- [x] `GET /api/v1/reports/exports` (`reports:read`) & `GET /api/v1/reports/exports/:id` (`reports:read`): strictly scoped to `requested_by = currentUser.id`.
- [x] `POST /api/v1/reports/exports` (`reports:export`, throttled):
  - Enforce cross-module permissions (`users:read` for `users_summary`, `audit:read` for `audit_logs`) and `REPORT_MAX_DAYS`.
  - Insert `report_exports` (`status_id` -> `report_export`/`pending`, UUID v7), enqueue BullMQ job, return `202 Accepted`, log `REPORT_EXPORT_REQUESTED`.
- [x] BullMQ worker processor:
  - Transition `status_id` (`processing` -> `completed` / `failed`), stream/chunk up to `REPORT_MAX_ROWS`, neutralize CSV/XLSX formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`), escape PDF templates, write to private `STORAGE_EXPORT_PATH`, update `file_path`, `file_name`, `completed_at` (or `error_message`).
- [x] `GET /api/v1/reports/exports/:id/download` (`reports:export`):
  - Verify `requested_by === currentUser.id`, `status === 'completed'` (else `409 CONFLICT`), and canonical path containment inside `STORAGE_EXPORT_PATH`; stream file with attachment headers; log `REPORT_EXPORT_DOWNLOADED`.
- [x] Update `common-tests/collection/` (`Reports/` endpoints).

### 1.7b Configuration Module (`src/modules/configuration/`)
- [x] Add `configurations` migration (`key`, `value`, `value_type`, `group`, `description`, `is_public`, `updated_by`, timestamps) and seed `configuration:read`/`configuration:update` permissions + canonical branding keys (`site.title`, `site.icon`, `site.logo`).
- [x] Implement `GET /api/v1/configuration/public` (public branding), `GET /api/v1/configuration` (`configuration:read`), and `PUT /api/v1/configuration` (`configuration:update`, URL/type validation + `CONFIGURATION_UPDATED` audit diff).
- [ ] Update `common-tests/collection/` (`Configuration/` endpoints) and unit/E2E tests.

### 1.8 NestJS Verification
- [x] Unit tests for auth rotation/reuse detection, `token_version` invalidation, CSRF guard, email liberation (`users` & `clients`), `statuses` validation, RBAC subset/escalation checks, CSV formula sanitization, and audit redaction (in-memory, no DB dependency).
- [x] E2E tests (`supertest`, sequential `fileParallelism: false`) configured via `api-nest/.env.test` (falling back to `.env.test.example`) against the isolated `<DB_DATABASE>_test` database — auto-migrating, clearing tables in FK-safe order, and re-seeding canonical data without touching the dev DB — covering all Phase 1 endpoints and negative security cases.

---

## Phase 2 — Backend B: Laravel (`api-laravel/`) & Contract Parity

### 2.1 Scaffold & Core Infrastructure
- [x] Scaffold official skeleton: `laravel new api-laravel` (PHP 8.2+, headless API configuration with `routes/api.php` enabled).
- [x] Install packages:
  - `firebase/php-jwt` (for exact `HS256` JWT parity with NestJS)
  - `dedoc/scramble` (or `darkaonline/l5-swagger`) serving OpenAPI JSON at `/api/docs-json` when `SWAGGER_ENABLED=true`
  - `maatwebsite/excel` (CSV/XLSX) and `barryvdh/laravel-dompdf` (PDF, configured with `isRemoteEnabled => false`) for exports (plus `predis/predis` for Redis queues/cache)
- [x] *Architecture note:* Use clean Eloquent models directly mapped to the `CONTRACT.md` tables (`roles`, `permissions`, `role_permissions`, `user_roles`, `audit_logs`) instead of default polymorphic Spatie table schemas, guaranteeing 100% SQL parity with `api-nest/`.
- [x] Implement cross-cutting infrastructure:
  - `SecurityHeadersMiddleware` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Strict-Transport-Security` in HTTPS).
  - `TrustProxies` configured via `TRUST_PROXY`, `RequestIdMiddleware` (validate incoming `X-Request-Id` as UUID or generate UUID v7, attach to log context, echo header), and Monolog channels under `STORAGE_LOG_PATH` (`app.log`, `error.log`, `error.reduced.log`) matching `CONTRACT.md`.
  - `ApiResponse` trait / `JsonResource` base returning `camelCase` fields and `{ data, meta: { requestId } }`, plus search wildcard escaping helper.
  - Global exception renderer in `bootstrap/app.php` matching `CONTRACT.md` error codes (`VALIDATION_ERROR` 422, `UNAUTHORIZED`, `TOKEN_EXPIRED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`) without leaking debug traces in production, localized via `APP_LOCALE=en|es` (`lang/en`, `lang/es`).
  - `config/cors.php` with `supports_credentials => true`, explicit `CORS_ORIGINS`, and `X-Requested-With` allowed.
  - `GET /api/v1/health` (minimal in production unless `HEALTH_DETAILS=true`), and `GET /api/v1/statuses` returning seeded status metadata.

### 2.2 Parallel Migrations & Seeding (`api-laravel/`)
- [x] Write Laravel migrations producing the exact same 10 tables (`statuses` first, including `users.token_version`), column types, indexes, and foreign keys as `api-nest/` for both `pgsql` and `mysql` connections.
- [x] Configure `HasVersion7Uuids` (Laravel 11+ native UUID v7 trait / `Str::uuid7()`) across all models.
- [x] Create idempotent seeders (`php artisan db:seed`) matching the 9 `statuses`, 15 permissions, `super_admin` + `viewer` roles, and admin user (`bcrypt` cost `10`–`12`).

### 2.3 Auth, RBAC, Users, Clients, Audit & Reports Parity
- [x] **Auth:** Implement `JwtService` (`firebase/php-jwt` pinned to `HS256`, `iss`/`aud`/`tv` claims), `JwtAuthMiddleware`, `CsrfOriginMiddleware` (`Origin`/`Referer` + `X-Requested-With: fetch`), dummy `bcrypt` timing protection, `refresh_tokens` rotation + `family_id` reuse detection, `token_version` invalidation, password policy (`10`–`72` bytes), and `HttpOnly` `refresh_token` cookie (`Path=/api/v1/auth`).
- [x] **RBAC & Users:** Implement `RequirePermission` middleware, Role/Permission controllers (with subset escalation guard), and User controller with `status_id` FK resolution, self-role/self-status lock, `refresh_tokens` + `token_version` revocation on `inactive`/`suspended`, and soft-delete (`deleted_at IS NULL` global scope, `.delete.<epoch_ms>` email liberation, self-delete `409 CONFLICT`).
- [x] **Clients (Reference CRUD Blueprint):** Implement `Client` model (with `SoftDeletes` / `deleted_at IS NULL` scope, `status_id` FK resolution, `.delete.<epoch_ms>` email liberation on delete), FormRequests, `ClientResource` (`camelCase` + `createdBy`), and `ClientController` matching `api-nest/`.
- [x] **Audit:** Implement `AuditService` with recursive sensitive-field redaction and read-only `AuditLogController`.
- [x] **Reports & Exports:** Implement `ReportController` (`summary`, `exports` list/create/show/download with cross-module permission checks, `requested_by` ownership scoping, `REPORT_MAX_DAYS`/`REPORT_MAX_ROWS` limits, private `storage/app/private/exports` path containment) and `GenerateReportExportJob` (CSV/XLSX formula sanitization, PDF HTML escaping + `isRemoteEnabled=false`):
  - Supports `QUEUE_CONNECTION=redis` on VPS and `QUEUE_CONNECTION=database` (or `sync` fallback via `.env`) on shared hosting while updating `report_exports.status_id` identically.
- [x] **Configuration:** Add `configurations` migration/seeder (`site.title`, `site.icon`, `site.logo` + `configuration:read`/`configuration:update` permissions), `Configuration` model, `ConfigurationService` (type & safe URL validation + `CONFIGURATION_UPDATED` audit diff), and `ConfigurationController` (`public`, `index`, `update`) matching `api-nest/`.

### 2.4 Laravel Verification (`api-laravel/`)
- [x] Unit & Feature tests (`php artisan test` via PHPUnit or Pest) configured via `api-laravel/.env.testing` targeting the isolated `<DB_DATABASE>_test` database with deterministic migration/seed reset so local dev data is never mutated:
  - `JwtService` `HS256` pinning, `token_version` invalidation, and `TOKEN_EXPIRED` error mapping
  - `CsrfOriginMiddleware` enforcement on `/refresh` & `/logout`, `refresh_tokens` rotation + `family_id` reuse revocation
  - `users` & `clients` soft-delete filtering and `.delete.<epoch_ms>` email liberation
  - `statuses` validation, `RequirePermission` middleware (`403 FORBIDDEN`), and privilege-escalation subset checks
  - `AuditService` recursive sensitive-field redaction and invalid `X-Request-Id` handling
  - `GenerateReportExportJob` execution under both `redis` and `database`/`sync` queue modes, export ownership IDOR check, and CSV formula sanitization

### 2.5 Shared Contract Parity Test Suite (`common-tests/contract/`)
- [x] Create a framework-agnostic REST test runner (e.g., Vitest + `fetch` or Playwright API request runner) parameterized by `API_BASE_URL` and cookie jar support.
- [x] Verify identical behavior against **both** `http://localhost:<nest_port>` and `http://localhost:<laravel_port>`:
  - Envelope shapes (`data`, `meta.requestId`, pagination `meta`) and `X-Request-Id` validation/regeneration
  - Error formats (`401 TOKEN_EXPIRED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT`, `422 VALIDATION_ERROR`)
  - `GET /api/v1/statuses` lookup and `422` validation on invalid status codes
  - Auth login -> `HttpOnly` refresh cookie -> CSRF header/origin check -> rotation -> reuse revocation -> logout/`token_version` rejection -> password change
  - Permission enforcement, subset/self-escalation blocks, and cross-module + ownership (`requested_by`) checks on exports
  - User & Client soft-delete hiding (`404` after delete) + `.delete.<epoch_ms>` email liberation allowing re-creation
  - Clients CRUD (`409` duplicate email, search/status filtering with wildcard escaping, audit diff)
  - Audit log creation and secret redaction
  - Report summary range limits + export status lifecycle (`pending` -> `completed`) + file download & formula neutralization

---

## Phase 3 — Frontend: Next.js (`web/`)

### 3.1 Scaffold & Typed API Client
- [x] Scaffold official skeleton: `npx create-next-app@latest web` (TypeScript, App Router, Tailwind CSS, ESLint).
- [x] Initialize `shadcn/ui` and core frontend packages:
  - `@tanstack/react-table` (server-side tables)
  - `@tanstack/react-query` (data fetching/caching)
  - `react-hook-form`, `zod`, `@hookform/resolvers`
  - `openapi-typescript` + `openapi-fetch` (or `orval`) generating typed client from `/api/docs-json`
- [x] Configure `NEXT_PUBLIC_API_URL` (strictly HTTP/JSON; zero direct DB dependencies), `NEXT_PUBLIC_LOCALE` (`en` default | `es`, static config with no UI language selector), and security headers in `next.config.*` (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`).

### 3.2 Auth Flow & App Shell
- [x] Auth client wrapper:
  - Keep `accessToken` in memory (never `localStorage`).
  - Always send `credentials: 'include'` on `/api/v1/auth/login`, `/api/v1/auth/refresh`, `/api/v1/auth/logout`, and `/api/v1/auth/me/password`, and send `X-Requested-With: fetch` on `/auth/refresh` and `/auth/logout` (CSRF guard).
  - Intercept `401 TOKEN_EXPIRED` with a single-flight `POST /api/v1/auth/refresh` lock so concurrent requests queue and retry once cleanly.
  - Bootstrap session on app load via refresh + `GET /api/v1/auth/me` to populate user, `roles[]`, and `permissions[]`.
- [x] Access control primitives:
  - `<Can permission="users:create">` component for conditional buttons/actions.
  - Route-level permission guard redirecting unauthorized users gracefully.
  - Permission-filtered sidebar navigation + theme toggle + account menu.

### 3.3 Reusable UI Primitives & Feature Pages
- [x] Build reusable `DataTable` component wired to URL query state (`page`, `limit`, `search`, `sortBy`, `sortOrder`) and pagination `meta`.
- [x] Build standardized API error mapper (maps `422 VALIDATION_ERROR` `details[]` directly onto `react-hook-form` fields) and status hook (`useStatuses(entityType)` backed by `GET /api/v1/statuses` for dropdowns/badges).
- [x] Implement MVP pages:
  - `/login` and `/profile` (tabbed profile: General — profile photo, edit name, change email; Security — change password; Summary — account status, roles, permissions, sign-in dates; Activity — personal audit activity)
  - `/users` (DataTable, create/edit drawer/modal, assign roles, soft-delete confirmation)
  - `/roles` (DataTable, create/edit role with grouped permission checkboxes, delete protection for system/assigned roles)
  - `/clients` (reference CRUD DataTable + search/status filter + create/edit/soft-delete blueprint)
  - `/audit-logs` (read-only DataTable, date/action/actor/resource filters, detail drawer showing formatted `before`/`after` JSON)
  - `/reports` (summary metrics cards & activity chart, export request form, export job polling list, download button)
- [x] Implement `/configuration` page (`configuration:read` / `configuration:update`, tabbed DB settings form for `branding`, `general`, `system`, `security`, and `reports`) and wire `GET /api/v1/configuration/public` into document title, favicon, login, maintenance banner, timezone/date formatting, default pagination, and sidebar branding.

### 3.4 Frontend Verification (`web/`)
- [x] Unit & component tests (Vitest + React Testing Library):
  - Single-flight `401 TOKEN_EXPIRED` -> `POST /api/v1/auth/refresh` lock (including `X-Requested-With` header) and queued request retry behavior
  - `<Can permission="..." />` conditional rendering and route permission guard
  - `422 VALIDATION_ERROR` `details[]` mapping onto `react-hook-form` fields
  - `DataTable` pagination/sort/search URL query synchronization and `useStatuses` rendering

---

## Phase 4 — End-to-End Interchangeability & Template Hardening

- [ ] **4.1 Full-Stack E2E Parity Run (Playwright)**
  - Boot `api-nest/` + `web/` -> run full Playwright E2E suite (login, create/edit/soft-delete user & client + re-create with same email, manage role permissions, verify audit logs, generate & download report).
  - Stop `api-nest/`, boot `api-laravel/` against the **same** database -> re-run the exact same Playwright E2E suite with zero edits to `web/`.
- [ ] **4.2 Cross-Runtime DB Compatibility Check**
  - Verify a user created and password-hashed in `api-nest/` logs in via `api-laravel/` (and vice versa) via shared `bcrypt` + UUID v7 + `refresh_tokens` schema.
- [ ] **4.3 CI Workflow (`.github/workflows/ci.yml`)**
  - Add GitHub Actions CI running only **1 database** and **1 backend** per job instance (no concurrent DBs or backends in the same run):
    - Supply-chain checks: committed lockfiles (`package-lock.json`/`pnpm-lock.yaml`, `composer.lock`), pinned GitHub Action SHAs, `npm audit --audit-level=high`, and `composer audit`.
    - Lint, typecheck, and unit tests for `api-nest/`, `api-laravel/`, and `web/`.
    - Selectable/matrix verification jobs where each job boots **one** DB service (`postgres` or `mysql`) + Redis (for `nest`), runs migrations + seeders, executes `common-tests/contract/` and Playwright E2E against the **single active backend** (`api-nest/` or `api-laravel/`).
- [ ] **4.4 Template Documentation (`README.md`)**
  - Document local setup for both backends, `.env` tables, database switching (`postgres` / `mysql`), VPS (NestJS or Laravel + Redis) vs shared hosting (Laravel + DB queue/sync) deployment guides, and checklist for cloning the base into a new project.
