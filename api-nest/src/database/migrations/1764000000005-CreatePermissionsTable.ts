import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  isMysqlRunner,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreatePermissionsTable1764000000005 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'permissions',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          varcharColumn('key', 100, { isNullable: false }),
          varcharColumn('module', 50, { isNullable: false }),
          varcharColumn('description', 255, { isNullable: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
        ],
        uniques: [
          {
            name: 'UQ_permissions_key',
            columnNames: ['key'],
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('permissions', true, true, true);
  }
}
