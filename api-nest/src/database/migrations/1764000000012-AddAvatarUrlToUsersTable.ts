import { type MigrationInterface, type QueryRunner, TableColumn } from 'typeorm';
import { varcharColumn } from '../utils/migration-helpers.js';

export class AddAvatarUrlToUsersTable1764000000012 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'users',
      new TableColumn(
        varcharColumn('avatar_url', 512, { isNullable: true }),
      ),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('users', 'avatar_url');
  }
}
