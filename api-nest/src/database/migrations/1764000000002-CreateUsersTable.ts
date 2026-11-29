import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  intColumn,
  isMysqlRunner,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateUsersTable1764000000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'users',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          varcharColumn('email', 255, { isNullable: false }),
          varcharColumn('password_hash', 255, { isNullable: false }),
          varcharColumn('first_name', 100, { isNullable: false }),
          varcharColumn('last_name', 100, { isNullable: false }),
          uuidColumn('status_id', isMysql, { isNullable: false }),
          intColumn('token_version', isMysql, { isNullable: false, default: 1 }),
          timestampColumn('last_login_at', isMysql, { isNullable: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
          timestampColumn('updated_at', isMysql, { isNullable: false }),
          timestampColumn('deleted_at', isMysql, { isNullable: true }),
        ],
        uniques: [
          {
            name: 'UQ_users_email',
            columnNames: ['email'],
          },
        ],
        indices: [
          {
            name: 'IDX_users_status_id',
            columnNames: ['status_id'],
          },
          {
            name: 'IDX_users_deleted_at',
            columnNames: ['deleted_at'],
          },
        ],
        foreignKeys: [
          {
            name: 'FK_users_status_id',
            columnNames: ['status_id'],
            referencedTableName: 'statuses',
            referencedColumnNames: ['id'],
            onDelete: 'RESTRICT',
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('users', true, true, true);
  }
}
