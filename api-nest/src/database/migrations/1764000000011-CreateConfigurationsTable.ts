import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  booleanColumn,
  isMysqlRunner,
  textColumn,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateConfigurationsTable1764000000011 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'configurations',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          varcharColumn('key', 100, { isNullable: false }),
          textColumn('value', { isNullable: true }),
          varcharColumn('value_type', 20, {
            isNullable: false,
            default: "'string'",
          }),
          varcharColumn('group', 50, {
            isNullable: false,
            default: "'general'",
          }),
          varcharColumn('description', 255, { isNullable: true }),
          booleanColumn('is_public', isMysql, false),
          uuidColumn('updated_by', isMysql, { isNullable: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
          timestampColumn('updated_at', isMysql, { isNullable: false }),
        ],
        uniques: [
          {
            name: 'UQ_configurations_key',
            columnNames: ['key'],
          },
        ],
        indices: [
          {
            name: 'IDX_configurations_group',
            columnNames: ['group'],
          },
        ],
        foreignKeys: [
          {
            name: 'FK_configurations_updated_by',
            columnNames: ['updated_by'],
            referencedTableName: 'users',
            referencedColumnNames: ['id'],
            onDelete: 'SET NULL',
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('configurations', true, true, true);
  }
}
