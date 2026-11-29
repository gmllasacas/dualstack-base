import { validateEnv } from '../config/env.validation.js';
import { AppDataSource } from './data-source.js';
import { seedDatabase } from './seeds/seed.service.js';

async function main(): Promise<void> {
  const env = validateEnv(process.env);
  await AppDataSource.initialize();

  try {
    const summary = await seedDatabase(AppDataSource, env);
    console.log(
      `Seeded ${summary.statusesCount} statuses, ${summary.permissionsCount} permissions, ${summary.rolesCount} roles, superAdmin=${summary.superAdminRoleId}, admin=${summary.adminUserId}`,
    );
  } finally {
    await AppDataSource.destroy();
  }
}

await main();
