import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RefreshTokensService } from '../auth/refresh-tokens.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import type { RolesService } from '../roles/roles.service.js';
import type { StatusesService } from '../statuses/statuses.service.js';
import { UsersService } from './users.service.js';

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
    delete: vi.fn().mockReturnThis(),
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
  permissions: ['users:read', 'users:create', 'users:update', 'users:delete'],
};

function makeDeps() {
  const resolveStatusId = vi
    .fn()
    .mockResolvedValue({ id: 'status-active', code: 'active' });
  const assertAssignableRoles = vi.fn().mockResolvedValue([]);
  const revokeAllForUser = vi.fn().mockResolvedValue(undefined);
  const auditRecord = vi.fn().mockResolvedValue(undefined);

  return {
    statusesService: { resolveStatusId } as unknown as StatusesService,
    rolesService: { assertAssignableRoles } as unknown as RolesService,
    refreshTokensService: {
      revokeAllForUser,
    } as unknown as RefreshTokensService,
    auditService: { record: auditRecord } as unknown as AuditService,
    resolveStatusId,
    assertAssignableRoles,
    revokeAllForUser,
    auditRecord,
  };
}

describe('UsersService', () => {
  it('findOne throws NotFoundException when user is missing or soft-deleted', async () => {
    const deps = makeDeps();
    const service = new UsersService(
      createDataSourceMock([{ getRawOne: undefined }]),
      deps.statusesService,
      deps.rolesService,
      deps.refreshTokensService,
      deps.auditService,
    );

    await expect(service.findOne('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('findAll escapes LIKE wildcards in search query', async () => {
    const andWhere = vi.fn().mockReturnThis();
    const deps = makeDeps();
    const service = new UsersService(
      createDataSourceMock([
        {
          onAndWhere: andWhere,
          getRawOne: { total: '0' },
          getRawMany: [],
        },
      ]),
      deps.statusesService,
      deps.rolesService,
      deps.refreshTokensService,
      deps.auditService,
    );

    const res = await service.findAll({
      page: 1,
      limit: 10,
      sortBy: 'createdAt',
      sortOrder: 'desc',
      search: '100%_test!',
    });

    expect(andWhere).toHaveBeenCalledWith(expect.any(String), {
      pattern: '%100!%!_test!!%',
    });
    expect(res.meta.total).toBe(0);
  });

  it('create rejects duplicate emails and records USER_CREATED without leaking password hash', async () => {
    const dupDeps = makeDeps();
    const dupService = new UsersService(
      createDataSourceMock([{ getRawOne: { id: 'existing-user' } }]),
      dupDeps.statusesService,
      dupDeps.rolesService,
      dupDeps.refreshTokensService,
      dupDeps.auditService,
    );
    await expect(
      dupService.create(
        {
          email: 'ADMIN@EXAMPLE.COM',
          password: 'StrongPassword123!',
          firstName: 'Jane',
          lastName: 'Doe',
        },
        ACTOR,
        META,
      ),
    ).rejects.toThrow(ConflictException);

    const now = new Date('2026-11-29T12:00:00.000Z');
    const deps = makeDeps();
    deps.assertAssignableRoles.mockResolvedValue([
      { id: 'role-viewer', name: 'viewer', displayName: 'Viewer' },
    ]);
    const service = new UsersService(
      createDataSourceMock(
        [
          { getRawOne: undefined },
          {
            getRawOne: {
              id: 'user-2',
              email: 'jane@example.com',
              firstName: 'Jane',
              lastName: 'Doe',
              status: 'active',
              lastLoginAt: null,
              createdAt: now,
              updatedAt: now,
            },
          },
          {
            getRawMany: [
              {
                userId: 'user-2',
                id: 'role-viewer',
                name: 'viewer',
                displayName: 'Viewer',
              },
            ],
          },
        ],
        [{}, {}],
      ),
      deps.statusesService,
      deps.rolesService,
      deps.refreshTokensService,
      deps.auditService,
    );

    const created = await service.create(
      {
        email: ' Jane@Example.com ',
        password: 'StrongPassword123!',
        firstName: ' Jane ',
        lastName: ' Doe ',
        roleIds: ['role-viewer'],
      },
      ACTOR,
      META,
    );

    expect(created.email).toBe('jane@example.com');
    expect(deps.resolveStatusId).toHaveBeenCalledWith('user', 'active');
    expect(deps.assertAssignableRoles).toHaveBeenCalledWith(
      ['role-viewer'],
      ACTOR,
    );
    expect(deps.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER_CREATED',
        changes: {
          after: expect.objectContaining({
            id: expect.any(String),
            email: 'jane@example.com',
            firstName: 'Jane',
            lastName: 'Doe',
            status: 'active',
            roles: ['viewer'],
          }),
        },
      }),
      expect.anything(),
    );
    const auditPayload = deps.auditRecord.mock.calls[0]?.[0] as {
      changes?: { after?: Record<string, unknown> };
    };
    expect(auditPayload.changes?.after?.passwordHash).toBeUndefined();
    expect(auditPayload.changes?.after?.password).toBeUndefined();
  });

  it('update blocks self-status changes and revokes sessions when deactivated', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const targetRow = {
      id: 'user-2',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      status: 'active',
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const selfDeps = makeDeps();
    const selfService = new UsersService(
      createDataSourceMock([
        { getRawOne: { ...targetRow, id: ACTOR.id } },
        { getRawMany: [] },
      ]),
      selfDeps.statusesService,
      selfDeps.rolesService,
      selfDeps.refreshTokensService,
      selfDeps.auditService,
    );
    await expect(
      selfService.update(ACTOR.id, { status: 'inactive' }, ACTOR, META),
    ).rejects.toThrow(ConflictException);

    const deps = makeDeps();
    deps.resolveStatusId.mockResolvedValue({
      id: 'status-inactive',
      code: 'inactive',
    });
    const setSpy = vi.fn().mockReturnThis();
    const service = new UsersService(
      createDataSourceMock(
        [
          { getRawOne: targetRow },
          { getRawMany: [] },
          { getRawOne: { ...targetRow, status: 'inactive' } },
          { getRawMany: [] },
        ],
        [{ onSet: setSpy }],
      ),
      deps.statusesService,
      deps.rolesService,
      deps.refreshTokensService,
      deps.auditService,
    );

    const updated = await service.update(
      'user-2',
      { status: 'inactive' },
      ACTOR,
      META,
    );

    expect(updated.status).toBe('inactive');
    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        status_id: 'status-inactive',
        token_version: expect.any(Function),
      }),
    );
    expect(deps.revokeAllForUser).toHaveBeenCalledWith(
      'user-2',
      expect.any(Date),
      expect.anything(),
    );
  });

  it('assignRoles blocks self-role modification and remove liberates email while blocking self-delete', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const userRow = {
      id: 'user-2',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      status: 'active',
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const selfDeps = makeDeps();
    const selfService = new UsersService(
      createDataSourceMock([
        { getRawOne: { ...userRow, id: ACTOR.id } },
        { getRawMany: [] },
        { getRawOne: { ...userRow, id: ACTOR.id } },
        { getRawMany: [] },
      ]),
      selfDeps.statusesService,
      selfDeps.rolesService,
      selfDeps.refreshTokensService,
      selfDeps.auditService,
    );
    await expect(
      selfService.assignRoles(ACTOR.id, { roleIds: [] }, ACTOR, META),
    ).rejects.toThrow(ConflictException);
    await expect(selfService.remove(ACTOR.id, ACTOR, META)).rejects.toThrow(
      ConflictException,
    );

    const deps = makeDeps();
    const setSpy = vi.fn().mockReturnThis();
    const service = new UsersService(
      createDataSourceMock(
        [{ getRawOne: userRow }, { getRawMany: [] }],
        [{ onSet: setSpy }],
      ),
      deps.statusesService,
      deps.rolesService,
      deps.refreshTokensService,
      deps.auditService,
    );

    const deleted = await service.remove('user-2', ACTOR, META);

    expect(deleted).toEqual({ success: true });
    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        email: expect.stringMatching(/^jane@example\.com\.delete\.\d+$/),
        deleted_at: expect.any(Date),
        token_version: expect.any(Function),
      }),
    );
    expect(deps.revokeAllForUser).toHaveBeenCalledWith(
      'user-2',
      expect.any(Date),
      expect.anything(),
    );
    expect(deps.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER_DELETED',
        changes: {
          before: expect.objectContaining({
            email: 'jane@example.com',
          }),
        },
      }),
      expect.anything(),
    );
  });

  it('blocks non-super_admin actors from updating, changing roles, or deleting a super_admin user', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const superAdminRow = {
      id: 'user-sa',
      email: 'sa@example.com',
      firstName: 'System',
      lastName: 'Admin',
      status: 'active',
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const superAdminRoles = [
      {
        userId: 'user-sa',
        id: 'role-sa',
        name: 'super_admin',
        displayName: 'Super Admin',
      },
    ];
    const standardAdmin: AuthenticatedUser = {
      ...ACTOR,
      id: 'user-admin',
      roles: ['admin'],
    };

    const makeService = () => {
      const deps = makeDeps();
      return new UsersService(
        createDataSourceMock([
          { getRawOne: superAdminRow },
          { getRawMany: superAdminRoles },
        ]),
        deps.statusesService,
        deps.rolesService,
        deps.refreshTokensService,
        deps.auditService,
      );
    };

    await expect(
      makeService().update('user-sa', { firstName: 'Hacked' }, standardAdmin, META),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      makeService().assignRoles('user-sa', { roleIds: ['role-viewer'] }, standardAdmin, META),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      makeService().remove('user-sa', standardAdmin, META),
    ).rejects.toThrow(ForbiddenException);
  });
});
