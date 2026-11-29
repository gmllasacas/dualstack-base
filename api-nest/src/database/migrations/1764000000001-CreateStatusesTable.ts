import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  booleanColumn,
  intColumn,
  isMysqlRunner,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateStatusesTable1764000000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'statuses',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          varcharColumn('entity_type', 50, { isNullable: false }),
          varcharColumn('code', 40, { isNullable: false }),
          varcharColumn('label', 100, { isNullable: false }),
          varcharColumn('description', 255, { isNullable: true }),
          intColumn('sort_order', isMysql, { isNullable: false, default: 0 }),
          booleanColumn('is_default', isMysql, false),
          timestampColumn('created_at', isMysql, { isNullable: false }),
          timestampColumn('updated_at', isMysql, { isNullable: false }),
        ],
        uniques: [
          {
            name: 'UQ_statuses_entity_type_code',
            columnNames: ['entity_type', 'code'],
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('statuses', true, true, true);
  }
}
