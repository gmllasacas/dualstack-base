import type { QueryRunner, TableColumnOptions } from 'typeorm';

export function isMysqlRunner(queryRunner: QueryRunner): boolean {
  return queryRunner.connection.options.type === 'mysql';
}

export function uuidColumn(
  name: string,
  isMysql: boolean,
  options: Partial<TableColumnOptions> = {},
): TableColumnOptions {
  return {
    name,
    type: isMysql ? 'char' : 'uuid',
    length: isMysql ? '36' : undefined,
    ...options,
  };
}

export function varcharColumn(
  name: string,
  length: number,
  options: Partial<TableColumnOptions> = {},
): TableColumnOptions {
  return {
    name,
    type: 'varchar',
    length: String(length),
    ...options,
  };
}

export function textColumn(
  name: string,
  options: Partial<TableColumnOptions> = {},
): TableColumnOptions {
  return {
    name,
    type: 'text',
    ...options,
  };
}

export function booleanColumn(
  name: string,
  isMysql: boolean,
  defaultValue: boolean,
  options: Partial<TableColumnOptions> = {},
): TableColumnOptions {
  return {
    name,
    type: isMysql ? 'tinyint' : 'boolean',
    length: isMysql ? '1' : undefined,
    isNullable: false,
    default: isMysql ? (defaultValue ? 1 : 0) : defaultValue,
    ...options,
  };
}

export function intColumn(
  name: string,
  isMysql: boolean,
  options: Partial<TableColumnOptions> = {},
): TableColumnOptions {
  return {
    name,
    type: isMysql ? 'int' : 'integer',
    ...options,
  };
}

export function jsonColumn(
  name: string,
  isMysql: boolean,
  options: Partial<TableColumnOptions> = {},
): TableColumnOptions {
  return {
    name,
    type: isMysql ? 'json' : 'jsonb',
    isNullable: true,
    ...options,
  };
}

export function timestampColumn(
  name: string,
  isMysql: boolean,
  options: Partial<TableColumnOptions> = {},
): TableColumnOptions {
  return {
    name,
    type: isMysql ? 'datetime' : 'timestamptz',
    precision: isMysql ? 3 : undefined,
    ...options,
  };
}
