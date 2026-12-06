import { z } from 'zod';

const booleanString = (defaultValue: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(defaultValue)
    .transform((value) => value === 'true');

const commaSeparatedList = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  );

export const seedPasswordSchema = (varName: string) =>
  z
    .string()
    .min(10, `${varName} must be at least 10 characters`)
    .refine(
      (value) => Buffer.byteLength(value, 'utf8') <= 72,
      `${varName} must not exceed 72 UTF-8 bytes`,
    );

const envSchema = z
  .object({
    APP_NAME: z.string().min(1).default('Project Base'),
    APP_SLUG: z
      .string()
      .regex(/^[a-z0-9-]+$/, 'APP_SLUG must be lowercase alphanumeric with hyphens')
      .default('app'),
    APP_ENV: z
      .enum(['local', 'development', 'test', 'staging', 'production'])
      .default('local'),
    APP_LOCALE: z.enum(['en', 'es']).default('es'),
    APP_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    APP_URL: z.string().url().default('http://localhost:3001'),

    DB_CONNECTION: z.enum(['postgres', 'mysql']).default('postgres'),
    DB_HOST: z.string().min(1).default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    DB_DATABASE: z.string().min(1),
    DB_USERNAME: z.string().min(1),
    DB_PASSWORD: z.string().default(''),

    REDIS_HOST: z.string().min(1).default('127.0.0.1'),
    REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
    REDIS_PASSWORD: z.string().default(''),

    JWT_ALGORITHM: z.literal('HS256').default('HS256'),
    JWT_SECRET: z
      .string()
      .refine(
        (value) => Buffer.byteLength(value, 'utf8') >= 32,
        'JWT_SECRET must be at least 32 bytes (256 bits)',
      ),
    JWT_ISSUER: z.string().min(1).default('app-api'),
    JWT_AUDIENCE: z.string().min(1).default('app-web'),

    REFRESH_COOKIE_NAME: z.string().min(1).default('refresh_token'),
    COOKIE_SECURE: booleanString('false'),
    COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),

    CORS_ORIGINS: commaSeparatedList.refine(
      (origins) => origins.length > 0 && !origins.includes('*'),
      'CORS_ORIGINS must specify explicit origins and never "*"',
    ),
    TRUST_PROXY: commaSeparatedList.default(['127.0.0.1', '::1']).refine(
      (proxies) => !proxies.includes('*') && !proxies.includes('true'),
      'TRUST_PROXY must list explicit proxy IPs/CIDRs and never "*" or "true"',
    ),

    SWAGGER_ENABLED: booleanString('false'),
    HEALTH_DETAILS: booleanString('false'),

    SEED_SUPER_ADMIN_EMAIL: z.string().email(),
    SEED_SUPER_ADMIN_PASSWORD: seedPasswordSchema('SEED_SUPER_ADMIN_PASSWORD'),
    SEED_ADMIN_EMAIL: z.string().email(),
    SEED_ADMIN_PASSWORD: seedPasswordSchema('SEED_ADMIN_PASSWORD'),

    STORAGE_LOG_PATH: z.string().min(1).default('./storage/logs'),
    STORAGE_EXPORT_PATH: z.string().min(1).default('./storage/exports'),
  })
  .superRefine((env, ctx) => {
    if (env.COOKIE_SAMESITE === 'none' && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true when COOKIE_SAMESITE=none',
      });
    }

    if (env.APP_ENV === 'production') {
      if (env.SWAGGER_ENABLED) {
        ctx.addIssue({
          code: 'custom',
          path: ['SWAGGER_ENABLED'],
          message: 'SWAGGER_ENABLED must be false in production',
        });
      }
      if (env.HEALTH_DETAILS) {
        ctx.addIssue({
          code: 'custom',
          path: ['HEALTH_DETAILS'],
          message: 'HEALTH_DETAILS must be false in production',
        });
      }
      if (
        env.JWT_SECRET.startsWith('CHANGE_ME') ||
        env.JWT_SECRET.startsWith('dev-local-jwt-secret') ||
        env.JWT_SECRET.startsWith('test-jwt-secret')
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be rotated from placeholder defaults in production',
        });
      }
      if (env.SEED_SUPER_ADMIN_PASSWORD === 'ChangeMe12345!') {
        ctx.addIssue({
          code: 'custom',
          path: ['SEED_SUPER_ADMIN_PASSWORD'],
          message: 'SEED_SUPER_ADMIN_PASSWORD must be changed from default in production',
        });
      }
      if (env.SEED_ADMIN_PASSWORD === 'ChangeMe12345!') {
        ctx.addIssue({
          code: 'custom',
          path: ['SEED_ADMIN_PASSWORD'],
          message: 'SEED_ADMIN_PASSWORD must be changed from default in production',
        });
      }
    }
  })
  .transform((env) => ({
    ...env,
    DB_PORT: env.DB_PORT ?? (env.DB_CONNECTION === 'mysql' ? 3306 : 5432),
  }));

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Validates raw process environment variables against the shared env contract.
 * Fails fast on startup if any required or security-critical variable is invalid.
 */
export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
