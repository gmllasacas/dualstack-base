import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  isMysqlRunner,
  textColumn,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateClientsTable1764000000008 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'clients',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          varcharColumn('name', 150, { isNullable: false }),
          varcharColumn('email', 255, { isNullable: false }),
          varcharColumn('phone', 30, { isNullable: true }),
          varcharColumn('company', 150, { isNullable: true }),
          uuidColumn('status_id', isMysql, { isNullable: false }),
          textColumn('notes', { isNullable: true }),
          uuidColumn('created_by', isMysql, { isNullable: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
          timestampColumn('updated_at', isMysql, { isNullable: false }),
          timestampColumn('deleted_at', isMysql, { isNullable: true }),
        ],
        uniques: [
          {
            name: 'UQ_clients_email',
            columnNames: ['email'],
          },
        ],
        indices: [
          {
            name: 'IDX_clients_status_id',
            columnNames: ['status_id'],
          },
          {
            name: 'IDX_clients_deleted_at',
            columnNames: ['deleted_at'],
          },
        ],
        foreignKeys: [
          {
            name: 'FK_clients_status_id',
            columnNames: ['status_id'],
            referencedTableName: 'statuses',
            referencedColumnNames: ['id'],
            onDelete: 'RESTRICT',
          },
          {
            name: 'FK_clients_created_by',
            columnNames: ['created_by'],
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
    await queryRunner.dropTable('clients', true, true, true);
  }
}
