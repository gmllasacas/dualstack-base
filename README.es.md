# Base Administrativa Full-Stack (Next.js + NestJS / Laravel)

[English](README.md) | Español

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

Plantilla base administrativa full-stack orientada a producción y construida sobre una **arquitectura guiada por contrato**: un único frontend en **Next.js** funciona de manera idéntica contra un backend en **NestJS (TypeScript)** o un backend en **Laravel (PHP)**, respaldados por **PostgreSQL** o **MySQL**.

El sistema está diseñado para ejecutar **un solo backend a la vez** sobre el mismo esquema relacional, permitiendo desplegar en un VPS con Node.js/Docker, un VPS con PHP/Laravel o hosting compartido estándar sin **ningún cambio en el frontend ni en la base de datos**.

---

## Aspectos Clave de Ingeniería

- **Backends Intercambiables mediante un Contrato Único ([CONTRACT.md](CONTRACT.md))**:
  Tanto `api-nest/` como `api-laravel/` implementan los mismos endpoints REST, payloads JSON en `camelCase`, claves primarias `UUID v7`, timestamps ISO 8601 en UTC, sobres uniformes de paginación/error y especificaciones OpenAPI (`/api/docs-json`).
- **Autenticación y Seguridad de Sesiones**:
  - Esquema híbrido de **JWT Bearer `HS256` de corta duración** (almacenado únicamente en memoria del navegador, nunca en `localStorage`) + **cookie `HttpOnly` con refresh token opaco** guardado como hash SHA-256 en `refresh_tokens`.
  - **Rotación de refresh tokens con detección de reuso (`family_id`)** (revoca toda la familia de tokens y registra `AUTH_TOKEN_REUSE_DETECTED` si se intenta reutilizar un token ya rotado).
  - **Revocación inmediata** mediante `users.token_version` al cerrar sesión, cambiar contraseña, desactivar/suspender o eliminar lógicamente.
  - **Protección CSRF por origen** (lista blanca `Origin`/`Referer` + `X-Requested-With: fetch`) en endpoints con cookie, verificación `bcrypt` ficticia contra enumeración por tiempo y compatibilidad `bcrypt` entre runtimes (`$2b$` / `$2y$`).
- **Control de Acceso Basado en Roles (RBAC) y Protección contra Escalación**:
  Tablas normalizadas `roles`, `permissions`, `role_permissions` y `user_roles` con resolución de permisos desde base de datos en cada petición protegida, validación de subconjunto contra escalación de privilegios (usuarios sin `super_admin` no pueden asignar/modificar `super_admin` ni otorgar permisos que no poseen) y guardas `<Can permission="..." />` en el frontend.
- **Borrado Lógico con Liberación de Correo y Módulo CRUD de Referencia**:
  `clients/` funciona como plantilla reutilizable para nuevos módulos de dominio. Los registros eliminados de `users` y `clients` se ocultan en toda la API (`deleted_at IS NULL`) y su `email` se sobrescribe como `<email>.delete.<epoch_ms>` para permitir volver a registrar la misma dirección sin colisiones.
- **Auditoría Inmutable (Append-Only)**:
  Registra eventos de seguridad y cambios (`before`/`after`, `actorId`, `ipAddress`, `userAgent`, `requestId`) con redacción recursiva de claves sensibles (`password`, `passwordHash`, `accessToken`, `refreshToken`, `secret`).
- **Reportes Asíncronos y Exportaciones Endurecidas**:
  Genera exportaciones **CSV**, **XLSX** y **PDF** mediante BullMQ/Redis (`api-nest/`) o Laravel Queues (`redis`, `database` o `sync` para hosting compartido), con neutralización de inyección de fórmulas en CSV/XLSX, PDFs con HTML escapado (`isRemoteEnabled = false`), validación de propiedad (IDOR) y contención canónica de rutas.
- **Configuración y Marca en Base de Datos**:
  Ajustes en tiempo de ejecución (`site.title`, `site.logo`, `site.icon`, `site.login_image`, zona horaria, formato de fecha, modo mantenimiento, límites de seguridad y textos legales) almacenados en `configurations`.
- **Paridad E2E Full-Stack y CI Matricial**:
  Verificado mediante suites unitarias/integración en las tres aplicaciones, una suite E2E compartida con Playwright ([common-tests/e2e/](common-tests/e2e/)) y un pipeline en GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) que valida ambos backends sobre PostgreSQL y MySQL.

---

## Arquitectura

```text
+-------------------------------------------------------------------+
|                        web/ (Next.js 16)                          |
|   React 19 · TypeScript · Tailwind CSS · shadcn/ui · TanStack     |
|   accessToken en memoria · Refresh único en 401 · Cliente OpenAPI |
+---------------------------------+---------------------------------+
                                  | HTTP/JSON (/api/v1) + Cookie HttpOnly
                                  v
          +-----------------------+-----------------------+
          |  Un solo backend activo a la vez (puerto 3001)|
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
|   Esquema unificado     |               |  BullMQ / Rate-limit /  |
|   snake_case (UUID v7)  |               |  Cola opcional Laravel  |
+-------------------------+               +-------------------------+
```

---

## Stack Tecnológico

| Capa | Tecnología |
| :--- | :--- |
| **Frontend (`web/`)** | Next.js 16, React 19, TypeScript, Tailwind CSS, shadcn/ui, TanStack Table & Query, React Hook Form + Zod, `openapi-fetch` |
| **Backend A (`api-nest/`)** | NestJS 12 (ESM, TypeScript estricto), TypeORM, Zod, `bcrypt`, Passport JWT (`HS256`), BullMQ, ExcelJS, PDFKit, Sharp, Pino, Vitest |
| **Backend B (`api-laravel/`)** | Laravel 13 (PHP 8.4), Eloquent, `firebase/php-jwt` (`HS256`), `maatwebsite/excel`, `barryvdh/laravel-dompdf`, `predis`, Scramble OpenAPI, PHPUnit |
| **Bases de Datos y Caché** | PostgreSQL 16+ (por defecto) o MySQL 8.4+, Redis 7+ |
| **Pruebas y CI** | Suite E2E de paridad en Playwright, colección OpenCollection, matriz GitHub Actions (`postgres` / `mysql` × `nest` / `laravel`) |

---

## Estructura del Repositorio

```text
.
├── api-nest/             # Backend A: NestJS 12 + TypeORM + BullMQ
├── api-laravel/          # Backend B: Laravel 13 + Eloquent + Queues
├── web/                  # Frontend: Next.js 16 + React 19 + shadcn/ui
├── common-tests/
│   ├── collection/       # Colección YAML OpenCollection compartida
│   └── e2e/              # Suite E2E Playwright compartida y runner
├── .github/workflows/    # GitHub Actions CI (supply-chain, calidad, matriz DB/backend)
├── docker-compose.yml    # Servicios opcionales PostgreSQL, MySQL 8.4 y Redis
├── .env.example          # Plantilla compartida de variables de entorno
├── CONTRACT.md           # Fuente única de verdad para API y esquema de BD
├── PLAN.md               # Plan de implementación por fases
└── TECHNICAL.md          # Guía técnica detallada (instalación, .env, despliegue)
```

---

## Inicio Rápido

Para la guía completa de instalación, tablas de variables `.env`, cambio de base de datos/backend y despliegue, consulta **[TECHNICAL.md](TECHNICAL.md)**.

1. **Levantar base de datos y Redis** (con Docker Compose o servicios locales como Laragon):
   ```bash
   docker compose up -d
   ```
2. **Levantar un backend** (por ejemplo `api-nest/` en el puerto `3001`):
   ```bash
   cd api-nest
   cp ../.env.example .env   # configura JWT_SECRET (>=32 caracteres) y credenciales de BD
   npm ci
   npm run migration:run
   npm run seed
   npm run start:dev
   ```
3. **Levantar el frontend** (`web/` en el puerto `3000`):
   ```bash
   cd web
   cp .env.example .env.local
   npm ci
   npm run dev
   ```
4. **Ejecutar la suite E2E de paridad con Playwright** (contra `app_test`):
   ```bash
   cd common-tests/e2e
   npm ci
   npx playwright install chromium
   npm run e2e:parity
   ```

---

## Documentación

- **[TECHNICAL.md](TECHNICAL.md)** — Instalación local para ambos backends, tablas `.env`, cambio entre PostgreSQL/MySQL, despliegue en VPS vs. hosting compartido y checklist de clonación.
- **[CONTRACT.md](CONTRACT.md)** — Especificación completa de la API, reglas de seguridad y esquema compartido de base de datos.
- **[PLAN.md](PLAN.md)** — Fases de implementación e hitos de verificación.
