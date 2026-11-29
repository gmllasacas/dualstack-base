import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  booleanColumn,
  isMysqlRunner,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateRolesTable1764000000004 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'roles',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          varcharColumn('name', 64, { isNullable: false }),
          varcharColumn('display_name', 100, { isNullable: false }),
          varcharColumn('description', 255, { isNullable: true }),
          booleanColumn('is_system', isMysql, false),
          timestampColumn('created_at', isMysql, { isNullable: false }),
          timestampColumn('updated_at', isMysql, { isNullable: false }),
        ],
        uniques: [
          {
            name: 'UQ_roles_name',
            columnNames: ['name'],
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('roles', true, true, true);
  }
}
