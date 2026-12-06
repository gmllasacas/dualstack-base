# Technical Setup, Operations & Deployment Guide

This guide covers local setup for `api-nest/`, `api-laravel/`, `web/`, and `common-tests/e2e/`, environment configuration, database and backend switching, deployment architectures (VPS vs. shared hosting), and the checklist for cloning this template into a new project.

For the full API and schema specification, see [CONTRACT.md](CONTRACT.md).

---

## 1. Prerequisites & Runtime Versions

| Component | Version / Requirement | Notes |
| :--- | :--- | :--- |
| **Node.js / npm** | `24.x` / `11.x` | Required for `api-nest/`, `web/`, and `common-tests/e2e/` |
| **PHP / Composer** | `8.4.x` (min `^8.3`) / `2.x` | Required for `api-laravel/` (`pdo_pgsql`, `pdo_mysql`, `gd`, `mbstring`, `xml`, `zip`) |
| **PostgreSQL (Default)** | `16+` | `postgres:16-alpine` in `docker-compose.yml` |
| **MySQL (Optional)** | `8.4+` | `mysql:8.4` (`utf8mb4` / `utf8mb4_unicode_ci`) |
| **Redis** | `7+` | Required for `api-nest/` BullMQ and rate-limiting; optional for `api-laravel/` |

---

## 2. Shared Environment Contract (`.env` Reference)

Root [.env.example](.env.example) defines the shared contract. Copy service-specific values into `api-nest/.env`, `api-laravel/.env`, and `web/.env.local` (never commit real `.env` files).

### Application & Localization

| Variable | Default / Example | Used By | Notes |
| :--- | :--- | :--- | :--- |
| `APP_NAME` | `"Project Base"` | Both | Display name |
| `APP_SLUG` | `app` | Both | Redis/BullMQ key prefix |
| `COMPOSE_PROJECT_NAME` | `app` | Docker | Isolates Compose project resources |
| `APP_ENV` | `local` | Both | `local` \| `testing` \| `production` |
| `APP_LOCALE` | `es` | Both | `en` \| `es` (API error/validation messages & status labels) |
| `APP_PORT` | `3001` (`nest`) / `8000` (`laravel`) | Both | Run active backend on `3001` when pairing with `web/` default `.env.local` |
| `APP_URL` | `http://localhost:3001` | Both | Public base URL of the active backend |
| `APP_KEY` | `base64:...` | `api-laravel` | Generated via `php artisan key:generate` |

### Database & Queues

| Variable | Default / Example | Used By | Notes |
| :--- | :--- | :--- | :--- |
| `DB_CONNECTION` | `postgres` | Both | `postgres` \| `mysql` |
| `DB_HOST` | `127.0.0.1` | Both | Database hostname |
| `DB_PORT` | `5432` (`postgres`) / `3306` (`mysql`) | Both | Database port |
| `DB_DATABASE` | `app` (dev) / `app_test` (tests) | Both | Keep dev and `*_test` databases separate |
| `DB_USERNAME` | `postgres` / `root` | Both | Database user |
| `DB_PASSWORD` | `""` | Both | Database password |
| `REDIS_HOST` | `127.0.0.1` | Both | Redis host |
| `REDIS_PORT` | `6379` | Both | Redis port |
| `REDIS_PASSWORD` | `""` / `null` | Both | Optional Redis auth password |
| `QUEUE_CONNECTION` | `redis` | `api-laravel` | `redis` (VPS), `database` (shared hosting cron), or `sync` |

### Auth, Cookies, CORS & Diagnostics

| Variable | Default / Example | Used By | Notes |
| :--- | :--- | :--- | :--- |
| `JWT_ALGORITHM` | `HS256` | Both | Pinned to `HS256` |
| `JWT_SECRET` | `>=32-byte random string` | Both | App fails fast on startup if `< 32` bytes |
| `JWT_ISSUER` | `app-api` | Both | Validated `iss` claim |
| `JWT_AUDIENCE` | `app-web` | Both | Validated `aud` claim |
| `REFRESH_COOKIE_NAME` | `refresh_token` | Both | `HttpOnly` refresh cookie name |
| `COOKIE_SECURE` | `false` (local) / `true` (prod) | Both | Must be `true` when `COOKIE_SAMESITE=none` |
| `COOKIE_SAMESITE` | `lax` | Both | `lax` \| `none` |
| `CORS_ORIGINS` | `http://localhost:3000` | Both | Comma-separated explicit origin allowlist (never `*`) |
| `TRUST_PROXY` | `127.0.0.1,::1` | Both | Explicit proxy IPs/CIDRs (never `*` or `true`) |
| `SWAGGER_ENABLED` | `true` (local) / `false` (prod) | Both | Gates `/api/docs` and `/api/docs-json` |
| `HEALTH_DETAILS` | `true` (local) / `false` (prod) | Both | Exposes `backend` and `database` fields on `/api/v1/health` |

### Seeding, Storage & Frontend

| Variable | Default / Example | Used By | Notes |
| :--- | :--- | :--- | :--- |
| `SEED_SUPER_ADMIN_EMAIL` | `superadmin@example.com` | Both | Change before production seeding |
| `SEED_SUPER_ADMIN_PASSWORD` | `ChangeMe12345!` | Both | Min 10 chars, max 72 UTF-8 bytes; must not use default in prod |
| `SEED_ADMIN_EMAIL` | `admin@example.com` | Both | Standard `admin` user (non-`super_admin`) |
| `SEED_ADMIN_PASSWORD` | `ChangeMe12345!` | Both | Min 10 chars, max 72 UTF-8 bytes |
| `STORAGE_LOG_PATH` | `./storage/logs` | Both | Outside any public web root |
| `STORAGE_EXPORT_PATH` | `./storage/exports` (`nest`) / `storage/app/private/exports` (`laravel`) | Both | Private directory for generated exports |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3001/api/v1` | `web/` | Active backend base URL |
| `NEXT_PUBLIC_LOCALE` | `es` | `web/` | `en` \| `es` (static build-time locale) |
| `NEXT_PUBLIC_APP_NAME` | `"Project Base"` | `web/` | Fallback title before DB config loads |

---

## 3. Local Setup

### 3.1 Infrastructure (PostgreSQL / MySQL & Redis)

Using Docker Compose:
```bash
# Default: PostgreSQL + Redis
docker compose up -d

# Or MySQL 8.4 + Redis
docker compose --profile mysql up -d mysql redis
```

Create both the development database (`app`) and the isolated test database (`app_test`) on your database server.

On Windows with Laragon, you can use Laragon's native PostgreSQL/MySQL and Redis services instead of Docker.

### 3.2 Backend A: NestJS (`api-nest/`)

```bash
cd api-nest
npm ci
# Configure api-nest/.env from ../.env.example (set JWT_SECRET >= 32 bytes)
npm run migration:run
npm run seed
npm run start:dev
```

- Listens on `http://localhost:3001`.
- BullMQ report export worker runs inside the NestJS process.
- OpenAPI spec (when `SWAGGER_ENABLED=true`): `http://localhost:3001/api/docs` and `/api/docs-json`.

### 3.3 Backend B: Laravel (`api-laravel/`)

```bash
cd api-laravel
composer install
cp .env.example .env
php artisan key:generate
# Update .env (DB_*, JWT_SECRET, APP_PORT=3001 if pairing with web/ directly)
php artisan migrate --force
php artisan db:seed --force

# Terminal 1: API server on port 3001 (matches web/.env.local)
php artisan serve --host=127.0.0.1 --port=3001

# Terminal 2: Queue worker (required when QUEUE_CONNECTION=redis or database)
php artisan queue:work redis --sleep=1 --tries=1
```

> **Windows / Laragon note:** If your default `php` in `PATH` is older than 8.3, invoke Laragon's PHP 8.4 binary explicitly (for example `D:\laragon\bin\php\php-8.4.12-nts-Win32-vs17-x64\php.exe`), and use `npm.cmd` / `npx.cmd` in PowerShell if `.ps1` execution policies block `npm`.

### 3.4 Frontend (`web/`)

```bash
cd web
cp .env.example .env.local
npm ci
npm run dev
```

- Listens on `http://localhost:3000`.
- To regenerate TypeScript API types from the active backend's OpenAPI spec (`SWAGGER_ENABLED=true`):
  ```bash
  npm run gen:api
  ```

---

## 4. Switching Databases & Backends

### Switching Database Engine (`postgres` <-> `mysql`)

1. Ensure the target database (`app` and `app_test`) exists on PostgreSQL (`5432`) or MySQL (`3306`).
2. Update `DB_CONNECTION`, `DB_PORT`, `DB_USERNAME`, and `DB_PASSWORD` in your backend `.env`:
   - PostgreSQL: `DB_CONNECTION=postgres`, `DB_PORT=5432`
   - MySQL 8.4: `DB_CONNECTION=mysql`, `DB_PORT=3306`
3. Run migrations and seeders for the active backend (`npm run migration:run && npm run seed` for NestJS, or `php artisan migrate --force && php artisan db:seed --force` for Laravel).

### Switching Active Backend (`api-nest/` <-> `api-laravel/`)

Only **one** backend runs on port `3001` at a time:
1. Stop `api-nest/` (or `api-laravel/`).
2. Boot the other backend on port `3001` pointing to the same database and `JWT_SECRET`.
3. `web/` requires **zero edits or rebuilds**.

> **Note:** When running both backends sequentially against the same database, avoid running `php artisan migrate` on a database initialized by TypeORM (`typeorm_migrations`) or vice versa—use one backend's migrations per database, or let `run-e2e.mjs` reset `app_test` automatically between standalone runs.

---

## 5. Testing & CI Verification

### Unit & Backend Integration Suites (Isolated `app_test` DB)

- **NestJS (`api-nest/`):**
  ```bash
  cd api-nest
  npm run lint
  npm test         # in-memory unit tests
  npm run test:e2e # Supertest E2E against app_test (configured via .env.test / .env.test.example)
  ```
- **Laravel (`api-laravel/`):**
  ```bash
  cd api-laravel
  ./vendor/bin/pint --test
  php artisan test --testsuite=Unit
  php artisan test # full Unit + Feature suite against app_test (configured via .env.testing)
  ```
- **Frontend (`web/`):**
  ```bash
  cd web
  npm run lint
  npm run typecheck
  npm test
  ```

### Full-Stack Playwright E2E Parity Suite (`common-tests/e2e/`)

[common-tests/e2e/scripts/run-e2e.mjs](common-tests/e2e/scripts/run-e2e.mjs) defaults to `DB_DATABASE=app_test` (automatically wiping, migrating, and seeding `app_test` so dev data in `app` is never touched):

```bash
cd common-tests/e2e
npm ci
npx playwright install chromium

npm run e2e:parity   # runs against api-nest/, switches to api-laravel/ on the same app_test DB, re-runs
npm run e2e:nest     # api-nest/ only
npm run e2e:laravel  # api-laravel/ only
```

Useful flags:
- `-- --headed` — watch Chromium live
- `-- --build` — force rebuild of `api-nest/` and `web/`
- `-- --db=app --no-reset` — target a specific DB without wiping

### GitHub Actions CI ([.github/workflows/ci.yml](.github/workflows/ci.yml))

Runs on pushes to `main`/`master` and pull requests:
- `supply-chain`: verifies committed lockfiles and runs `npm audit --audit-level=high` + `composer audit`.
- `nest-quality`, `laravel-quality`, `web-quality`: lint, typecheck, and unit tests.
- `e2e-postgres` & `e2e-mysql`: matrix jobs booting **one** database + Redis and **one** backend (`nest` or `laravel`) per job instance, then running the Playwright parity suite.

---

## 6. Deployment Guides

### Option A: VPS Deployment (NestJS or Laravel + Redis)

Recommended for full async BullMQ/Redis throughput, dedicated workers, and TLS termination behind Nginx/Caddy:

1. **Reverse Proxy (Nginx/Caddy)**:
   - Serve `web/` (`npm run build && npm run start` on `127.0.0.1:3000`) at `https://app.example.com`.
   - Proxy `/api/` (or host `https://api.example.com`) to the single active backend on `127.0.0.1:3001`.
   - Set `TRUST_PROXY` to your proxy IP/CIDR (for example `127.0.0.1,::1`) and forward `X-Forwarded-For` / `X-Forwarded-Proto`.
2. **Production Environment Hardening**:
   - `APP_ENV=production`, `APP_DEBUG=false` (`laravel`)
   - `SWAGGER_ENABLED=false`, `HEALTH_DETAILS=false`
   - `COOKIE_SECURE=true` (`COOKIE_SAMESITE=lax` if same-site proxy, or `none` if separate subdomain/origin)
   - Strong random `JWT_SECRET` (`openssl rand -base64 48`), non-default `SEED_*` passwords, explicit `CORS_ORIGINS=https://app.example.com`.
3. **Process Manager (systemd / Supervisor / PM2)**:
   - **If using `api-nest/`**: run `node dist/main` (BullMQ export worker runs inside the same process).
   - **If using `api-laravel/`**: run PHP-FPM + Nginx pointing to `api-laravel/public`, and run `php artisan queue:work redis --sleep=3 --tries=3` under Supervisor.

### Option B: Shared Hosting Deployment (Laravel + DB Queue or Sync)

For cPanel / shared PHP hosting without Node.js or Redis daemons:

1. Deploy `api-laravel/` with document root pointed strictly to `api-laravel/public/` (keeping `storage/` and `.env` outside web-accessible paths).
2. Configure `.env` with `DB_CONNECTION=mysql` (or `postgres`), `CACHE_STORE=database`, `SESSION_DRIVER=array`, and:
   - **With cron access**: `QUEUE_CONNECTION=database` and a scheduled cron every minute running:
     ```bash
     php /path/to/api-laravel/artisan queue:work database --stop-when-empty --tries=3
     ```
   - **Without cron/background workers**: `QUEUE_CONNECTION=sync` (exports generate inline during the `POST /api/v1/reports/exports` request while keeping the exact same `report_exports` status/download API).
3. Deploy `web/` on Vercel, Netlify, or a static/Node host with `NEXT_PUBLIC_API_URL=https://api.example.com/api/v1`, `CORS_ORIGINS=https://app.example.com`, `COOKIE_SECURE=true`, and `COOKIE_SAMESITE=none` (if `web/` and `api-laravel/` are on different origins).

---

## 7. Checklist for Cloning Into a New Project

- [ ] **Choose your runtime & database**: decide between `api-nest/` or `api-laravel/` (remove the unused backend if you do not need dual-backend parity going forward) and `postgres` vs. `mysql`.
- [ ] **Update identity & branding**: set `APP_NAME`, `APP_SLUG`, `COMPOSE_PROJECT_NAME`, and `NEXT_PUBLIC_APP_NAME`; update branding/timezone/legal defaults in the `configurations` table via `/configuration`.
- [ ] **Rotate all secrets & seed credentials**: generate a fresh `JWT_SECRET` (`>=32` bytes), Laravel `APP_KEY`, and replace `SEED_SUPER_ADMIN_*` / `SEED_ADMIN_*` before seeding production.
- [ ] **Harden production flags**: verify `SWAGGER_ENABLED=false`, `HEALTH_DETAILS=false`, `APP_DEBUG=false`, `COOKIE_SECURE=true`, explicit `CORS_ORIGINS`, and explicit `TRUST_PROXY`.
- [ ] **Replicate the CRUD blueprint**: copy the `clients` module pattern (DTO/FormRequest validation, `status_id` resolution via `statuses`, soft-delete email liberation, RBAC permission keys, and `AuditService` diffs) for new domain entities.
- [ ] **Update CI**: adjust [.github/workflows/ci.yml](.github/workflows/ci.yml) if you remove one backend or database engine.
