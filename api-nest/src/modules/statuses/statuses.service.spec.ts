import { UnprocessableEntityException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { I18nService } from '../../common/i18n/i18n.service.js';
import { StatusesService } from './statuses.service.js';

interface MockQbConfig {
  getRawMany?: ReturnType<typeof vi.fn>;
  getRawOne?: ReturnType<typeof vi.fn>;
}

function createQueryBuilderMock(config: MockQbConfig) {
  const andWhere = vi.fn().mockReturnThis();
  const where = vi.fn().mockReturnThis();
  const orderBy = vi.fn().mockReturnThis();
  const addOrderBy = vi.fn().mockReturnThis();
  const qb = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where,
    andWhere,
    orderBy,
    addOrderBy,
    getRawMany: config.getRawMany ?? vi.fn().mockResolvedValue([]),
    getRawOne: config.getRawOne ?? vi.fn().mockResolvedValue(undefined),
  };
  return { qb, where, andWhere, orderBy, addOrderBy };
}

function createI18nMock(
  translations: Record<string, string> = {},
): I18nService {
  return {
    translate: vi.fn((key: string) => translations[key] ?? key),
  } as unknown as I18nService;
}

describe('StatusesService', () => {
  it('lists statuses, applies entityType filter, and translates labels with fallback', async () => {
    const getRawMany = vi.fn().mockResolvedValue([
      {
        id: 'status-1',
        entityType: 'client',
        code: 'active',
        label: 'Active DB',
        description: null,
        sortOrder: '1',
        isDefault: 1,
      },
      {
        id: 'status-2',
        entityType: 'client',
        code: 'inactive',
        label: 'Inactive DB',
        description: 'Disabled client',
        sortOrder: 2,
        isDefault: 0,
      },
    ]);
    const { qb, where } = createQueryBuilderMock({ getRawMany });
    const dataSource = {
      createQueryBuilder: vi.fn(() => qb),
    } as unknown as DataSource;
    const i18n = createI18nMock({
      'statuses.client.active': 'Activo',
    });

    const service = new StatusesService(dataSource, i18n);
    const result = await service.findAll('client');

    expect(where).toHaveBeenCalledWith('s.entity_type = :entityType', {
      entityType: 'client',
    });
    expect(result).toEqual([
      {
        id: 'status-1',
        entityType: 'client',
        code: 'active',
        label: 'Activo',
        description: null,
        sortOrder: 1,
        isDefault: true,
      },
      {
        id: 'status-2',
        entityType: 'client',
        code: 'inactive',
        label: 'Inactive DB',
        description: 'Disabled client',
        sortOrder: 2,
        isDefault: false,
      },
    ]);
  });

  it('resolves explicit or default status and rejects unknown codes with 422 VALIDATION_ERROR', async () => {
    const getRawOne = vi
      .fn()
      .mockResolvedValueOnce({ id: 'status-default', code: 'active' })
      .mockResolvedValueOnce({ id: 'status-suspended', code: 'suspended' })
      .mockResolvedValueOnce(undefined);
    const { qb, andWhere, orderBy, addOrderBy } = createQueryBuilderMock({
      getRawOne,
    });
    const dataSource = {
      createQueryBuilder: vi.fn(() => qb),
    } as unknown as DataSource;
    const i18n = createI18nMock({
      'errors.validationFailed': 'Validation failed.',
      'validation.invalidStatusCode': 'Invalid status code.',
    });

    const service = new StatusesService(dataSource, i18n);

    await expect(service.resolveStatusId('user')).resolves.toEqual({
      id: 'status-default',
      code: 'active',
    });
    expect(orderBy).toHaveBeenCalledWith('s.is_default', 'DESC');
    expect(addOrderBy).toHaveBeenCalledWith('s.sort_order', 'ASC');

    await expect(
      service.resolveStatusId('user', 'suspended'),
    ).resolves.toEqual({
      id: 'status-suspended',
      code: 'suspended',
    });
    expect(andWhere).toHaveBeenCalledWith('s.code = :code', {
      code: 'suspended',
    });

    const rejected = service.resolveStatusId('client', 'pending');
    await expect(rejected).rejects.toThrow(UnprocessableEntityException);
    await expect(rejected).rejects.toMatchObject({
      response: {
        code: 'VALIDATION_ERROR',
        details: [{ field: 'status', message: 'Invalid status code.' }],
      },
    });
  });
});
