import { ConflictException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import type { StatusesService } from '../statuses/statuses.service.js';
import { ClientsService } from './clients.service.js';

interface QbStep {
  getRawOne?: unknown;
  getRawMany?: unknown[];
  onAndWhere?: ReturnType<typeof vi.fn>;
  onSet?: ReturnType<typeof vi.fn>;
}

function createMockQb(step: QbStep = {}) {
  const qb = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: step.onAndWhere ?? vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: step.onSet ?? vi.fn().mockReturnThis(),
    clone: vi.fn(() => qb),
    getRawOne: vi.fn().mockResolvedValue(step.getRawOne),
    getRawMany: vi.fn().mockResolvedValue(step.getRawMany ?? []),
    execute: vi.fn().mockResolvedValue({ affected: 1 }),
  };
  return qb;
}

function createDataSourceMock(topSteps: QbStep[], txSteps: QbStep[] = []) {
  const topQueue = [...topSteps];
  const txQueue = [...txSteps];
  const txManager = {
    createQueryBuilder: vi.fn(() => createMockQb(txQueue.shift() ?? {})),
  };
  const dataSource = {
    manager: {
      createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    },
    createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    transaction: vi.fn(
      async (cb: (manager: typeof txManager) => Promise<unknown>) =>
        cb(txManager),
    ),
  };
  return dataSource as unknown as DataSource;
}

const META: RequestMetadata = {
  requestId: 'req-1',
  ipAddress: '127.0.0.1',
  userAgent: 'vitest',
};

const ACTOR: AuthenticatedUser = {
  id: 'actor-1',
  email: 'admin@example.com',
  firstName: 'System',
  lastName: 'Admin',
  status: 'active',
  tokenVersion: 1,
  lastLoginAt: null,
  roles: ['super_admin'],
  permissions: ['clients:read', 'clients:create', 'clients:update', 'clients:delete'],
};

function makeDeps() {
  const resolveStatusId = vi
    .fn()
    .mockResolvedValue({ id: 'status-active', code: 'active' });
  const auditRecord = vi.fn().mockResolvedValue(undefined);
  return {
    statusesService: { resolveStatusId } as unknown as StatusesService,
    auditService: { record: auditRecord } as unknown as AuditService,
    resolveStatusId,
    auditRecord,
  };
}

describe('ClientsService', () => {
  it('findOne throws NotFoundException when client does not exist', async () => {
    const deps = makeDeps();
    const service = new ClientsService(
      createDataSourceMock([{ getRawOne: undefined }]),
      deps.statusesService,
      deps.auditService,
    );

    await expect(service.findOne('missing-client')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('findAll escapes LIKE wildcards and applies status filter', async () => {
    const andWhere = vi.fn().mockReturnThis();
    const deps = makeDeps();
    const service = new ClientsService(
      createDataSourceMock([
        {
          onAndWhere: andWhere,
          getRawOne: { total: '0' },
          getRawMany: [],
        },
      ]),
      deps.statusesService,
      deps.auditService,
    );

    const res = await service.findAll({
      page: 1,
      limit: 20,
      sortBy: 'createdAt',
      sortOrder: 'desc',
      search: '50%_acme\\',
      status: 'inactive',
    });

    expect(andWhere).toHaveBeenCalledWith(expect.any(String), {
      pattern: '%50\\%\\_acme\\\\%',
    });
    expect(andWhere).toHaveBeenCalledWith('s.code = :status', {
      status: 'inactive',
    });
    expect(res.meta.total).toBe(0);
  });

  it('create normalizes text fields, blocks duplicate email (409), and records CLIENT_CREATED', async () => {
    const dupDeps = makeDeps();
    const dupService = new ClientsService(
      createDataSourceMock([{ getRawOne: { id: 'client-1' } }]),
      dupDeps.statusesService,
      dupDeps.auditService,
    );
    await expect(
      dupService.create(
        { name: 'Acme', email: 'CONTACT@ACME.TEST' },
        ACTOR,
        META,
      ),
    ).rejects.toThrow(ConflictException);

    const now = new Date('2026-11-29T12:00:00.000Z');
    const deps = makeDeps();
    const service = new ClientsService(
      createDataSourceMock(
        [
          { getRawOne: undefined },
          {
            getRawOne: {
              id: 'client-2',
              name: 'Acme Corp',
              email: 'contact@acme.test',
              phone: null,
              company: 'Acme Holdings',
              status: 'active',
              notes: null,
              createdAt: now,
              updatedAt: now,
              creatorId: ACTOR.id,
              creatorEmail: ACTOR.email,
              creatorFirstName: ACTOR.firstName,
              creatorLastName: ACTOR.lastName,
            },
          },
        ],
        [{}],
      ),
      deps.statusesService,
      deps.auditService,
    );

    const created = await service.create(
      {
        name: ' Acme Corp ',
        email: ' CONTACT@ACME.TEST ',
        phone: '   ',
        company: ' Acme Holdings ',
      },
      ACTOR,
      META,
    );

    expect(deps.resolveStatusId).toHaveBeenCalledWith('client', 'active');
    expect(created).toMatchObject({
      name: 'Acme Corp',
      email: 'contact@acme.test',
      phone: null,
      company: 'Acme Holdings',
      createdBy: {
        id: ACTOR.id,
        email: ACTOR.email,
      },
    });
    expect(deps.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CLIENT_CREATED',
        resourceType: 'client',
      }),
      expect.anything(),
    );
  });

  it('update checks unique email only when email changes and logs CLIENT_UPDATED diff', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const beforeRow = {
      id: 'client-2',
      name: 'Acme Corp',
      email: 'contact@acme.test',
      phone: null,
      company: 'Acme Holdings',
      status: 'active',
      notes: 'initial',
      createdAt: now,
      updatedAt: now,
      creatorId: null,
      creatorEmail: null,
      creatorFirstName: null,
      creatorLastName: null,
    };

    const dupDeps = makeDeps();
    const dupService = new ClientsService(
      createDataSourceMock([
        { getRawOne: beforeRow },
        { getRawOne: { id: 'other-client' } },
      ]),
      dupDeps.statusesService,
      dupDeps.auditService,
    );
    await expect(
      dupService.update(
        'client-2',
        { email: 'taken@acme.test' },
        ACTOR,
        META,
      ),
    ).rejects.toThrow(ConflictException);

    const deps = makeDeps();
    deps.resolveStatusId.mockResolvedValue({
      id: 'status-inactive',
      code: 'inactive',
    });
    const service = new ClientsService(
      createDataSourceMock(
        [
          { getRawOne: beforeRow },
          {
            getRawOne: {
              ...beforeRow,
              status: 'inactive',
              notes: null,
            },
          },
        ],
        [{}],
      ),
      deps.statusesService,
      deps.auditService,
    );

    const updated = await service.update(
      'client-2',
      { status: 'inactive', notes: null },
      ACTOR,
      META,
    );

    expect(updated.status).toBe('inactive');
    expect(deps.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CLIENT_UPDATED',
        changes: {
          before: expect.objectContaining({ status: 'active', notes: 'initial' }),
          after: expect.objectContaining({ status: 'inactive', notes: null }),
        },
      }),
      expect.anything(),
    );
  });

  it('remove soft-deletes client, liberates email, and preserves original email in audit log', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const clientRow = {
      id: 'client-2',
      name: 'Acme Corp',
      email: 'contact@acme.test',
      phone: null,
      company: null,
      status: 'active',
      notes: null,
      createdAt: now,
      updatedAt: now,
      creatorId: null,
      creatorEmail: null,
      creatorFirstName: null,
      creatorLastName: null,
    };
    const deps = makeDeps();
    const setSpy = vi.fn().mockReturnThis();
    const service = new ClientsService(
      createDataSourceMock([{ getRawOne: clientRow }], [{ onSet: setSpy }]),
      deps.statusesService,
      deps.auditService,
    );

    const result = await service.remove('client-2', ACTOR, META);

    expect(result).toEqual({ success: true });
    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        email: expect.stringMatching(/^contact@acme\.test\.delete\.\d+$/),
        deleted_at: expect.any(Date),
      }),
    );
    expect(deps.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CLIENT_DELETED',
        changes: {
          before: expect.objectContaining({
            email: 'contact@acme.test',
          }),
        },
      }),
      expect.anything(),
    );
  });
});
