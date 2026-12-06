import { validateEnv } from './env.validation.js';

const validBaseEnv = {
  DB_CONNECTION: 'postgres',
  DB_HOST: '127.0.0.1',
  DB_DATABASE: 'app',
  DB_USERNAME: 'postgres',
  DB_PASSWORD: '',
  JWT_SECRET: 'a-very-secure-secret-that-is-at-least-32-bytes',
  CORS_ORIGINS: 'http://localhost:3000',
  SEED_SUPER_ADMIN_EMAIL: 'superadmin@example.com',
  SEED_SUPER_ADMIN_PASSWORD: 'ChangeMe12345!',
  SEED_ADMIN_EMAIL: 'admin@example.com',
  SEED_ADMIN_PASSWORD: 'ChangeMe12345!',
};

describe('validateEnv', () => {
  it('accepts valid configuration and infers default DB ports', () => {
    const pg = validateEnv(validBaseEnv);
    expect(pg.DB_PORT).toBe(5432);
    expect(pg.JWT_ALGORITHM).toBe('HS256');
    expect(pg.CORS_ORIGINS).toEqual(['http://localhost:3000']);

    const mysql = validateEnv({
      ...validBaseEnv,
      DB_CONNECTION: 'mysql',
      APP_LOCALE: 'es',
    });
    expect(mysql.DB_PORT).toBe(3306);
    expect(mysql.APP_LOCALE).toBe('es');
  });

  it('rejects unsupported APP_LOCALE values', () => {
    expect(() =>
      validateEnv({ ...validBaseEnv, APP_LOCALE: 'fr' }),
    ).toThrow(/APP_LOCALE/);
  });

  it('rejects JWT_SECRET shorter than 32 bytes', () => {
    expect(() =>
      validateEnv({ ...validBaseEnv, JWT_SECRET: 'too-short' }),
    ).toThrow(/JWT_SECRET/);
  });

  it('rejects wildcard CORS_ORIGINS', () => {
    expect(() =>
      validateEnv({ ...validBaseEnv, CORS_ORIGINS: '*' }),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('rejects COOKIE_SAMESITE=none when COOKIE_SECURE=false', () => {
    expect(() =>
      validateEnv({
        ...validBaseEnv,
        COOKIE_SAMESITE: 'none',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('enforces password length min 10 chars and max 72 UTF-8 bytes', () => {
    expect(() =>
      validateEnv({ ...validBaseEnv, SEED_ADMIN_PASSWORD: 'short' }),
    ).toThrow(/SEED_ADMIN_PASSWORD/);

    expect(() =>
      validateEnv({
        ...validBaseEnv,
        SEED_ADMIN_PASSWORD: 'a'.repeat(73),
      }),
    ).toThrow(/72 UTF-8 bytes/);
  });

  it('rejects insecure defaults when APP_ENV=production', () => {
    expect(() =>
      validateEnv({
        ...validBaseEnv,
        APP_ENV: 'production',
        SWAGGER_ENABLED: 'true',
      }),
    ).toThrow(/SWAGGER_ENABLED/);

    expect(() =>
      validateEnv({
        ...validBaseEnv,
        APP_ENV: 'production',
        HEALTH_DETAILS: 'true',
      }),
    ).toThrow(/HEALTH_DETAILS/);

    expect(() =>
      validateEnv({
        ...validBaseEnv,
        APP_ENV: 'production',
        JWT_SECRET: 'CHANGE_ME_GENERATE_AT_LEAST_32_BYTE_RANDOM_SECRET',
      }),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      validateEnv({
        ...validBaseEnv,
        APP_ENV: 'production',
        SEED_ADMIN_PASSWORD: 'ChangeMe12345!',
      }),
    ).toThrow(/SEED_ADMIN_PASSWORD/);
  });
});
