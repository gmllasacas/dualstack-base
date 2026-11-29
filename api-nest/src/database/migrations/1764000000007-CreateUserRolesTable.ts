import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  isMysqlRunner,
  timestampColumn,
  uuidColumn,
} from '../utils/migration-helpers.js';

export class CreateUserRolesTable1764000000007 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'user_roles',
        columns: [
          uuidColumn('user_id', isMysql, { isPrimary: true }),
          uuidColumn('role_id', isMysql, { isPrimary: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
        ],
        foreignKeys: [
          {
            name: 'FK_user_roles_user_id',
            columnNames: ['user_id'],
            referencedTableName: 'users',
            referencedColumnNames: ['id'],
            onDelete: 'CASCADE',
          },
          {
            name: 'FK_user_roles_role_id',
            columnNames: ['role_id'],
            referencedTableName: 'roles',
            referencedColumnNames: ['id'],
            onDelete: 'CASCADE',
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('user_roles', true, true, true);
  }
}
