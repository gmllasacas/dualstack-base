# Full-Stack Admin Base (Next.js + NestJS / Laravel)

English | [Español](README.es.md)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5%2F6-3178C6?style=flat&logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?style=flat&logo=nestjs&logoColor=white)
![Laravel](https://img.shields.io/badge/Laravel-13-FF2D20?style=flat&logo=laravel&logoColor=white)
![PHP](https://img.shields.io/badge/PHP-8.4-777BB4?style=flat&logo=php&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B-4169E1?style=flat&logo=postgresql&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8.4-4479A1?style=flat&logo=mysql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7%2B-DC382D?style=flat&logo=redis&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?style=flat&logo=playwright&logoColor=white)

A production-oriented full-stack admin platform template built around a **contract-first architecture**: a single **Next.js** frontend operates identically against either a **NestJS (TypeScript)** backend or a **Laravel (PHP)** backend, backed by **PostgreSQL** or **MySQL**.

The system is designed so **only one backend runs at a time** against the shared relational schema—allowing teams to deploy on a Node.js/Docker VPS, a PHP/Laravel VPS, or standard shared hosting with **zero changes to the frontend or database**.

---

## Key Engineering Highlights

- **Interchangeable Backends via Single API Contract ([CONTRACT.md](CONTRACT.md))**:
  Both `api-nest/` and `api-laravel/` implement identical REST endpoints, `camelCase` JSON payloads, `UUID v7` primary keys, UTC ISO 8601 timestamps, pagination/error envelopes, and OpenAPI specifications (`/api/docs-json`).
- **Authentication & Session Security**:
  - Hybrid **short-lived `HS256` Bearer JWT** (kept strictly in browser memory, never `localStorage`) + **`HttpOnly` opaque refresh token cookie** persisted as a SHA-256 hash in `refresh_tokens`.
  - **Refresh token rotation with `family_id` reuse detection** (revoking the entire token family and logging `AUTH_TOKEN_REUSE_DETECTED` if a rotated token is replayed).
  - **Immediate revocation** via `users.token_version` on logout, password change, deactivation/suspension, or soft-delete.
  - **CSRF origin guard** (`Origin`/`Referer` allowlist + `X-Requested-With: fetch`) on cookie endpoints, dummy `bcrypt` timing protection on login, and cross-runtime `bcrypt` (`$2b$` / `$2y$`) compatibility.
- **Role-Based Access Control (RBAC) & Escalation Protection**:
  Normalized `roles`, `permissions`, `role_permissions`, and `user_roles` tables with DB-resolved permissions on every protected request, privilege-escalation subset checks (non-`super_admin` actors cannot assign or modify `super_admin` or grant permissions they do not hold), and `<Can permission="..." />` UI guards.
- **Soft-Delete with Email Liberation & Reference CRUD Blueprint**:
  `clients/` serves as a clean, copy-paste domain module blueprint. Soft-deleted `users` and `clients` are hidden everywhere (`deleted_at IS NULL`) and their `email` is rewritten to `<email>.delete.<epoch_ms>` so the original address can be re-registered without unique constraint collisions.
- **Append-Only Audit Trail**:
  Records security and mutation events (`before`/`after` diffs, `actorId`, `ipAddress`, `userAgent`, `requestId`) with recursive redaction of sensitive keys (`password`, `passwordHash`, `accessToken`, `refreshToken`, `secret`).
- **Async Reports & Hardened File Exports**:
  Generates **CSV**, **XLSX**, and **PDF** exports via BullMQ/Redis (`api-nest/`) or Laravel Queues (`redis`, `database`, or `sync` for shared hosting), with CSV/XLSX formula-injection neutralization, HTML-escaped PDFs (`isRemoteEnabled = false`), ownership IDOR checks, and canonical path containment.
- **Database-Backed Configuration & Branding**:
  Runtime settings (`site.title`, `site.logo`, `site.icon`, `site.login_image`, timezone, date format, maintenance mode, security limits, legal modals) stored in `configurations` and served safely to unauthenticated and authenticated screens.
- **Full-Stack E2E Parity & Matrix CI**:
  Verified by unit/integration suites across all three apps, a shared Playwright E2E suite ([common-tests/e2e/](common-tests/e2e/)), and a GitHub Actions matrix pipeline ([.github/workflows/ci.yml](.github/workflows/ci.yml)) testing both backends across both PostgreSQL and MySQL.

---

## Architecture

```text
+-------------------------------------------------------------------+
|                        web/ (Next.js 16)                          |
|   React 19 · TypeScript · Tailwind CSS · shadcn/ui · TanStack     |
|   In-memory accessToken · Single-flight 401 refresh · OpenAPI     |
+---------------------------------+---------------------------------+
                                  | HTTP/JSON (/api/v1) + HttpOnly Cookie
                                  v
          +-----------------------+-----------------------+
          |  Run ONE active backend at a time (port 3001) |
          +-----------------------+-----------------------+
          |                                               |
+---------v---------+                           +---------v---------+
|  api-nest/        |                           |  api-laravel/     |
|  NestJS 12 (TS)   |                           |  Laravel 13 (PHP) |
|  TypeORM + BullMQ |                           |  Eloquent + Queue |
+---------+---------+                           +---------+---------+
          |                                               |
          +-----------------------+-----------------------+
                                  |
             +--------------------+--------------------+
             v                                         v
+-------------------------+               +-------------------------+
|   PostgreSQL / MySQL    |               |          Redis          |
|   Unified snake_case    |               |  BullMQ / Rate-limit /  |
|   schema (UUID v7)      |               |  Optional Laravel queue |
+-------------------------+               +-------------------------+
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend (`web/`)** | Next.js 16, React 19, TypeScript, Tailwind CSS, shadcn/ui, TanStack Table & Query, React Hook Form + Zod, `openapi-fetch` |
| **Backend A (`api-nest/`)** | NestJS 12 (ESM, strict TypeScript), TypeORM, Zod, `bcrypt`, Passport JWT (`HS256`), BullMQ, ExcelJS, PDFKit, Sharp, Pino, Vitest |
| **Backend B (`api-laravel/`)** | Laravel 13 (PHP 8.4), Eloquent, `firebase/php-jwt` (`HS256`), `maatwebsite/excel`, `barryvdh/laravel-dompdf`, `predis`, Scramble OpenAPI, PHPUnit |
| **Databases & Cache** | PostgreSQL 16+ (default) or MySQL 8.4+, Redis 7+ |
| **Testing & CI** | Playwright E2E parity suite, OpenCollection API collection, GitHub Actions matrix (`postgres` / `mysql` × `nest` / `laravel`) |

---

## Repository Structure

```text
.
├── api-nest/             # Backend A: NestJS 12 + TypeORM + BullMQ
├── api-laravel/          # Backend B: Laravel 13 + Eloquent + Queues
├── web/                  # Frontend: Next.js 16 + React 19 + shadcn/ui
├── common-tests/
│   ├── collection/       # Shared OpenCollection YAML API collection
│   └── e2e/              # Shared Playwright full-stack parity suite & runner
├── .github/workflows/    # GitHub Actions CI (supply-chain, quality, DB/backend matrix)
├── docker-compose.yml    # Optional PostgreSQL, MySQL 8.4, and Redis services
├── .env.example          # Shared environment contract template
├── CONTRACT.md           # Single source of truth for API & DB parity
├── PLAN.md               # Phased implementation roadmap
└── TECHNICAL.md          # Detailed local setup, env tables, switching & deployment guide
```

---

## Quick Start

For complete setup, environment variable tables, database/backend switching, and deployment guides, see **[TECHNICAL.md](TECHNICAL.md)**.

1. **Start database & Redis** (via Docker Compose or local services such as Laragon):
   ```bash
   docker compose up -d
   ```
2. **Start one backend** (for example `api-nest/` on port `3001`):
   ```bash
   cd api-nest
   cp ../.env.example .env   # set JWT_SECRET (>=32 chars) and DB credentials
   npm ci
   npm run migration:run
   npm run seed
   npm run start:dev
   ```
3. **Start the frontend** (`web/` on port `3000`):
   ```bash
   cd web
   cp .env.example .env.local
   npm ci
   npm run dev
   ```
4. **Run the full-stack Playwright E2E parity check** (against `app_test`):
   ```bash
   cd common-tests/e2e
   npm ci
   npx playwright install chromium
   npm run e2e:parity
   ```

---

## Documentation

- **[TECHNICAL.md](TECHNICAL.md)** — Local setup for both backends, `.env` reference tables, PostgreSQL/MySQL switching, VPS vs. shared hosting deployment, and new-project checklist.
- **[CONTRACT.md](CONTRACT.md)** — Complete API specification, security rules, and shared database schema.
- **[PLAN.md](PLAN.md)** — Implementation phases and verification milestones.
