import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { I18nService } from '../../common/i18n/i18n.service.js';
import { AuditService, redactAuditValue } from './audit.service.js';

interface QbStep {
  getRawOne?: unknown;
  getRawMany?: unknown[];
  onAndWhere?: ReturnType<typeof vi.fn>;
  onValues?: ReturnType<typeof vi.fn>;
}

function createMockQb(step: QbStep = {}) {
  const qb = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: step.onAndWhere ?? vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: step.onValues ?? vi.fn().mockReturnThis(),
    clone: vi.fn(() => qb),
    getRawOne: vi.fn().mockResolvedValue(step.getRawOne),
    getRawMany: vi.fn().mockResolvedValue(step.getRawMany ?? []),
    execute: vi.fn().mockResolvedValue({ affected: 1 }),
  };
  return qb;
}

function createDataSourceMock(steps: QbStep[]) {
  const queue = [...steps];
  return {
    manager: {
      createQueryBuilder: vi.fn(() => createMockQb(queue.shift() ?? {})),
    },
    createQueryBuilder: vi.fn(() => createMockQb(queue.shift() ?? {})),
  } as unknown as DataSource;
}

function createI18nMock(): I18nService {
  return {
    translate: vi.fn((key: string) => key),
  } as unknown as I18nService;
}

describe('AuditService', () => {
  it('recursively redacts sensitive auth and secret fields', () => {
    const input = {
      before: {
        email: 'user@example.com',
        passwordHash: '$2b$12$secret',
      },
      after: {
        password: 'plain-password',
        currentPassword: 'old',
        newPassword: 'new',
        nested: [
          {
            accessToken: 'jwt-abc',
            refreshToken: 'opaque-xyz',
            secret: 'top-secret',
            safeField: 'visible',
          },
        ],
      },
    };

    expect(redactAuditValue(input)).toEqual({
      before: {
        email: 'user@example.com',
        passwordHash: '[REDACTED]',
      },
      after: {
        password: '[REDACTED]',
        currentPassword: '[REDACTED]',
        newPassword: '[REDACTED]',
        nested: [
          {
            accessToken: '[REDACTED]',
            refreshToken: '[REDACTED]',
            secret: '[REDACTED]',
            safeField: 'visible',
          },
        ],
      },
    });
  });

  it('record redacts payloads and truncates ipAddress/userAgent to column limits', async () => {
    const valuesSpy = vi.fn().mockReturnThis();
    const service = new AuditService(
      createDataSourceMock([{ onValues: valuesSpy }]),
      createI18nMock(),
    );

    const id = await service.record({
      actorId: 'actor-1',
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'user',
      resourceId: 'actor-1',
      changes: { after: { accessToken: 'secret-jwt' } },
      metadata: { refreshToken: 'secret-refresh' },
      ipAddress: 'x'.repeat(60),
      userAgent: 'u'.repeat(600),
      requestId: 'req-1',
    });

    expect(typeof id).toBe('string');
    expect(valuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        actor_id: 'actor-1',
        action: 'AUTH_LOGIN_SUCCESS',
        changes: JSON.stringify({ after: { accessToken: '[REDACTED]' } }),
        metadata: JSON.stringify({ refreshToken: '[REDACTED]' }),
        ip_address: 'x'.repeat(45),
        user_agent: 'u'.repeat(512),
      }),
    );
  });

  it('findAll rejects inverted from/to range with 422 VALIDATION_ERROR', async () => {
    const service = new AuditService(createDataSourceMock([]), createI18nMock());

    await expect(
      service.findAll({
        page: 1,
        limit: 20,
        sortOrder: 'desc',
        from: '2026-11-29T12:00:00.000Z',
        to: '2026-11-28T12:00:00.000Z',
      }),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('findAll applies filters, parses stringified JSON, and maps actor summaries', async () => {
    const andWhere = vi.fn().mockReturnThis();
    const createdAt = new Date('2026-11-29T15:00:00.000Z');
    const service = new AuditService(
      createDataSourceMock([
        {
          getRawOne: { value: 'UTC' },
        },
        {
          onAndWhere: andWhere,
          getRawOne: { total: '1' },
          getRawMany: [
            {
              id: 'audit-1',
              actorId: 'actor-1',
              action: 'CLIENT_UPDATED',
              resourceType: 'client',
              resourceId: 'client-1',
              changes: JSON.stringify({ after: { name: 'Acme' } }),
              metadata: null,
              ipAddress: '127.0.0.1',
              userAgent: 'vitest',
              requestId: 'req-1',
              createdAt,
              actorUserId: 'actor-1',
              actorEmail: 'admin@example.com',
              actorFirstName: 'System',
              actorLastName: 'Admin',
            },
          ],
        },
      ]),
      createI18nMock(),
    );

    const res = await service.findAll({
      page: 1,
      limit: 10,
      sortOrder: 'asc',
      actorId: 'actor-1',
      action: 'CLIENT_UPDATED',
      resourceType: 'client',
      resourceId: 'client-1',
      from: '2026-11-29',
      to: '2026-11-29',
      search: '50%_acme!',
    });

    expect(andWhere).toHaveBeenCalledWith('al.actor_id = :actorId', {
      actorId: 'actor-1',
    });
    expect(andWhere).toHaveBeenCalledWith('al.action = :action', {
      action: 'CLIENT_UPDATED',
    });
    expect(andWhere).toHaveBeenCalledWith(expect.any(String), {
      pattern: '%50!%!_acme!!%',
    });
    expect(res.data).toEqual([
      {
        id: 'audit-1',
        actorId: 'actor-1',
        actor: {
          id: 'actor-1',
          email: 'admin@example.com',
          firstName: 'System',
          lastName: 'Admin',
        },
        action: 'CLIENT_UPDATED',
        resourceType: 'client',
        resourceId: 'client-1',
        changes: { after: { name: 'Acme' } },
        metadata: null,
        ipAddress: '127.0.0.1',
        userAgent: 'vitest',
        requestId: 'req-1',
        createdAt: '2026-11-29T15:00:00.000Z',
      },
    ]);
    expect(res.meta).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it('findOne throws NotFoundException when entry is missing', async () => {
    const service = new AuditService(
      createDataSourceMock([{ getRawOne: undefined }]),
      createI18nMock(),
    );

    await expect(service.findOne('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });
});
