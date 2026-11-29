import {
  booleanColumn,
  intColumn,
  jsonColumn,
  timestampColumn,
  uuidColumn,
} from './migration-helpers.js';

describe('migration column helpers', () => {
  it('maps logical types to PostgreSQL column definitions', () => {
    expect(uuidColumn('id', false, { isPrimary: true })).toEqual({
      name: 'id',
      type: 'uuid',
      length: undefined,
      isPrimary: true,
    });
    expect(booleanColumn('is_default', false, false)).toEqual({
      name: 'is_default',
      type: 'boolean',
      length: undefined,
      isNullable: false,
      default: false,
    });
    expect(intColumn('token_version', false, { default: 1 })).toEqual({
      name: 'token_version',
      type: 'integer',
      default: 1,
    });
    expect(jsonColumn('changes', false)).toEqual({
      name: 'changes',
      type: 'jsonb',
      isNullable: true,
    });
    expect(timestampColumn('created_at', false)).toEqual({
      name: 'created_at',
      type: 'timestamptz',
      precision: undefined,
    });
  });

  it('maps logical types to MySQL 8+ column definitions', () => {
    expect(uuidColumn('id', true, { isPrimary: true })).toEqual({
      name: 'id',
      type: 'char',
      length: '36',
      isPrimary: true,
    });
    expect(booleanColumn('is_system', true, true)).toEqual({
      name: 'is_system',
      type: 'tinyint',
      length: '1',
      isNullable: false,
      default: 1,
    });
    expect(intColumn('token_version', true, { default: 1 })).toEqual({
      name: 'token_version',
      type: 'int',
      default: 1,
    });
    expect(jsonColumn('changes', true)).toEqual({
      name: 'changes',
      type: 'json',
      isNullable: true,
    });
    expect(timestampColumn('created_at', true)).toEqual({
      name: 'created_at',
      type: 'datetime',
      precision: 3,
    });
  });
});
