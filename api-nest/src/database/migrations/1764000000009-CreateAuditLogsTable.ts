import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  isMysqlRunner,
  jsonColumn,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateAuditLogsTable1764000000009 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'audit_logs',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          uuidColumn('actor_id', isMysql, { isNullable: true }),
          varcharColumn('action', 100, { isNullable: false }),
          varcharColumn('resource_type', 100, { isNullable: false }),
          varcharColumn('resource_id', 100, { isNullable: true }),
          jsonColumn('changes', isMysql),
          jsonColumn('metadata', isMysql),
          varcharColumn('ip_address', 45, { isNullable: true }),
          varcharColumn('user_agent', 512, { isNullable: true }),
          uuidColumn('request_id', isMysql, { isNullable: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
        ],
        indices: [
          {
            name: 'IDX_audit_logs_action',
            columnNames: ['action'],
          },
          {
            name: 'IDX_audit_logs_resource_type',
            columnNames: ['resource_type'],
          },
          {
            name: 'IDX_audit_logs_resource_id',
            columnNames: ['resource_id'],
          },
          {
            name: 'IDX_audit_logs_request_id',
            columnNames: ['request_id'],
          },
          {
            name: 'IDX_audit_logs_created_at',
            columnNames: ['created_at'],
          },
        ],
        foreignKeys: [
          {
            name: 'FK_audit_logs_actor_id',
            columnNames: ['actor_id'],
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
    await queryRunner.dropTable('audit_logs', true, true, true);
  }
}
