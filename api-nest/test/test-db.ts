import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { buildTestEnv } from './test-db-core.js';

export {
  buildTestEnv,
  buildTestRawEnv,
  migrateAndSeedTestDatabase,
  resetAndSeedTestRows,
  TEST_ALLOWED_ORIGIN,
  TEST_BLOCKED_ORIGIN,
} from './test-db-core.js';

/**
 * Boots an initialized NestExpressApplication configured for E2E testing.
 */
export async function bootE2eApp(
  overrides: Record<string, string> = {},
): Promise<NestExpressApplication> {
  const validatedConfig = buildTestEnv(overrides);

  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(ConfigService)
    .useValue(new ConfigService(validatedConfig))
    .compile();

  const instance = moduleFixture.createNestApplication<NestExpressApplication>();
  configureApp(instance);
  await instance.init();
  return instance;
}
