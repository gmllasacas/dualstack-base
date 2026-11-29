import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  isMysqlRunner,
  timestampColumn,
  uuidColumn,
} from '../utils/migration-helpers.js';

export class CreateRolePermissionsTable1764000000006
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'role_permissions',
        columns: [
          uuidColumn('role_id', isMysql, { isPrimary: true }),
          uuidColumn('permission_id', isMysql, { isPrimary: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
        ],
        foreignKeys: [
          {
            name: 'FK_role_permissions_role_id',
            columnNames: ['role_id'],
            referencedTableName: 'roles',
            referencedColumnNames: ['id'],
            onDelete: 'CASCADE',
          },
          {
            name: 'FK_role_permissions_permission_id',
            columnNames: ['permission_id'],
            referencedTableName: 'permissions',
            referencedColumnNames: ['id'],
            onDelete: 'CASCADE',
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('role_permissions', true, true, true);
  }
}
