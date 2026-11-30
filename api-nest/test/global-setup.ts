import { migrateAndSeedTestDatabase } from './test-db-core.js';

/** Runs TypeORM migrations and baseline seeding once before all E2E suites. */
export async function setup(): Promise<void> {
  await migrateAndSeedTestDatabase();
}
