import { AppDataSource } from './data-source.js';

const direction = process.argv[2] === 'revert' ? 'revert' : 'up';

async function main(): Promise<void> {
  await AppDataSource.initialize();
  try {
    if (direction === 'revert') {
      await AppDataSource.undoLastMigration();
      console.log('Reverted last migration.');
    } else {
      const executed = await AppDataSource.runMigrations();
      console.log(`Executed ${executed.length} migration(s).`);
    }
  } finally {
    await AppDataSource.destroy();
  }
}

await main();
