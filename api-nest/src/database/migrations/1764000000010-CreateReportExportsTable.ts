import { type MigrationInterface, type QueryRunner, Table } from 'typeorm';
import {
  isMysqlRunner,
  jsonColumn,
  textColumn,
  timestampColumn,
  uuidColumn,
  varcharColumn,
} from '../utils/migration-helpers.js';

export class CreateReportExportsTable1764000000010
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isMysql = isMysqlRunner(queryRunner);

    await queryRunner.createTable(
      new Table({
        name: 'report_exports',
        columns: [
          uuidColumn('id', isMysql, { isPrimary: true }),
          varcharColumn('type', 64, { isNullable: false }),
          varcharColumn('format', 16, { isNullable: false }),
          jsonColumn('filters', isMysql),
          uuidColumn('status_id', isMysql, { isNullable: false }),
          varcharColumn('file_path', 512, { isNullable: true }),
          varcharColumn('file_name', 255, { isNullable: true }),
          textColumn('error_message', { isNullable: true }),
          uuidColumn('requested_by', isMysql, { isNullable: false }),
          timestampColumn('completed_at', isMysql, { isNullable: true }),
          timestampColumn('created_at', isMysql, { isNullable: false }),
          timestampColumn('updated_at', isMysql, { isNullable: false }),
        ],
        indices: [
          {
            name: 'IDX_report_exports_status_id',
            columnNames: ['status_id'],
          },
          {
            name: 'IDX_report_exports_requested_by',
            columnNames: ['requested_by'],
          },
        ],
        foreignKeys: [
          {
            name: 'FK_report_exports_status_id',
            columnNames: ['status_id'],
            referencedTableName: 'statuses',
            referencedColumnNames: ['id'],
            onDelete: 'RESTRICT',
          },
          {
            name: 'FK_report_exports_requested_by',
            columnNames: ['requested_by'],
            referencedTableName: 'users',
            referencedColumnNames: ['id'],
            onDelete: 'RESTRICT',
          },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('report_exports', true, true, true);
  }
}
