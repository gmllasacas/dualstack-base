import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  isMysqlRunner,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateRefreshTokensTable1764000000003
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'refresh_tokens',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          uuidColumn('user_id', isMysql, { isNullable: false }),
          varcharColumn('token_hash', 64, { isNullable: false }),
          uuidColumn('family_id', isMysql, { isNullable: false }),
          timestampColumn('expires_at', isMysql, { isNullable: false }),
          timestampColumn('revoked_at', isMysql, { isNullable: true }),
          uuidColumn('replaced_by_id', isMysql, { isNullable: true }),
          varcharColumn('ip_address', 45, { isNullable: true }),
          varcharColumn('user_agent', 512, { isNullable: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
        ],
        uniques: [
          {
            name: 'UQ_refresh_tokens_token_hash',
            columnNames: ['token_hash'],
          },
        ],
        indices: [
          {
            name: 'IDX_refresh_tokens_user_id',
            columnNames: ['user_id'],
          },
          {
            name: 'IDX_refresh_tokens_family_id',
            columnNames: ['family_id'],
          },
        ],
        foreignKeys: [
          {
            name: 'FK_refresh_tokens_user_id',
            columnNames: ['user_id'],
            referencedTableName: 'users',
            referencedColumnNames: ['id'],
            onDelete: 'CASCADE',
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('refresh_tokens', true, true, true);
  }
}
