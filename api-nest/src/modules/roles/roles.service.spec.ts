import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import type { I18nService } from '../../common/i18n/i18n.service.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import { RolesService } from './roles.service.js';

interface QbStep {
  getRawOne?: unknown;
  getRawMany?: unknown[];
}

function createMockQb(step: QbStep = {}) {
  const qb = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    clone: vi.fn(() => qb),
    getRawOne: vi.fn().mockResolvedValue(step.getRawOne),
    getRawMany: vi.fn().mockResolvedValue(step.getRawMany ?? []),
    execute: vi.fn().mockResolvedValue({ affected: 1 }),
  };
  return qb;
}

function createDataSourceMock(
  topSteps: QbStep[],
  txSteps: QbStep[] = [],
  dbType: 'postgres' | 'mysql' = 'postgres',
) {
  const topQueue = [...topSteps];
  const txQueue = [...txSteps];
  const txManager = {
    createQueryBuilder: vi.fn(() => createMockQb(txQueue.shift() ?? {})),
  };
  const dataSource = {
    options: { type: dbType },
    manager: {
      createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    },
    createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    transaction: vi.fn(
      async (cb: (manager: typeof txManager) => Promise<unknown>) =>
        cb(txManager),
    ),
  };
  return {
    dataSource: dataSource as unknown as DataSource,
    txManager,
  };
}

const META: RequestMetadata = {
  requestId: 'req-1',
  ipAddress: '127.0.0.1',
  userAgent: 'vitest',
};

function makeActor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: 'actor-1',
    email: 'actor@example.com',
    firstName: 'Test',
    lastName: 'Actor',
    status: 'active',
    tokenVersion: 1,
    lastLoginAt: null,
    roles: ['manager'],
    permissions: ['roles:read', 'roles:create', 'roles:update', 'roles:delete', 'clients:read'],
    ...overrides,
  };
}

function createI18nMock(): I18nService {
  return {
    translate: vi.fn((key: string) => key),
  } as unknown as I18nService;
}

describe('RolesService', () => {
  it('findOne throws NotFoundException when role does not exist', async () => {
    const { dataSource } = createDataSourceMock([{ getRawOne: undefined }]);
    const auditRecord = vi.fn();
    const service = new RolesService(
      dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );

    await expect(service.findOne('missing-role')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('create rejects duplicate names (409), invalid permissionIds (422), and privilege escalation (403)', async () => {
    const auditRecord = vi.fn();
    const dupSource = createDataSourceMock([{ getRawOne: { id: 'existing-id' } }]);
    const dupService = new RolesService(
      dupSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      dupService.create(
        { name: 'Admin', displayName: 'Admin', permissionIds: [] },
        makeActor(),
        META,
      ),
    ).rejects.toThrow(ConflictException);

    const missingPermSource = createDataSourceMock([
      { getRawOne: undefined },
      { getRawMany: [{ id: 'perm-1', key: 'clients:read', module: 'clients', description: null }] },
    ]);
    const missingPermService = new RolesService(
      missingPermSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      missingPermService.create(
        {
          name: 'custom_role',
          displayName: 'Custom',
          permissionIds: ['perm-1', 'perm-2'],
        },
        makeActor(),
        META,
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    const escSource = createDataSourceMock([
      { getRawOne: undefined },
      {
        getRawMany: [
          { id: 'perm-secret', key: 'users:delete', module: 'users', description: null },
        ],
      },
    ]);
    const escService = new RolesService(
      escSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      escService.create(
        {
          name: 'escalated',
          displayName: 'Escalated',
          permissionIds: ['perm-secret'],
        },
        makeActor(),
        META,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('create inserts role, permissions, and records ROLE_CREATED audit event', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const perm = {
      id: 'perm-1',
      key: 'clients:read',
      module: 'clients',
      description: 'Read clients',
    };
    const { dataSource } = createDataSourceMock(
      [
        { getRawOne: undefined },
        { getRawMany: [perm] },
        {
          getRawOne: {
            id: 'role-new',
            name: 'auditor_custom',
            displayName: 'Auditor Custom',
            description: null,
            isSystem: false,
            createdAt: now,
            updatedAt: now,
          },
        },
        { getRawMany: [{ roleId: 'role-new', ...perm }] },
      ],
      [{}, {}],
    );
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const service = new RolesService(
      dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );

    const created = await service.create(
      {
        name: '  Auditor_Custom ',
        displayName: ' Auditor Custom ',
        permissionIds: ['perm-1'],
      },
      makeActor(),
      META,
    );

    expect(created).toMatchObject({
      name: 'auditor_custom',
      displayName: 'Auditor Custom',
      isSystem: false,
    });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'actor-1',
        action: 'ROLE_CREATED',
        resourceType: 'role',
        changes: {
          after: expect.objectContaining({
            name: 'auditor_custom',
            permissionKeys: ['clients:read'],
          }),
        },
      }),
      expect.anything(),
    );
  });

  it('update protects super_admin and system roles from unauthorized edits or permission stripping', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const superAdminRow = {
      id: 'role-sa',
      name: 'super_admin',
      displayName: 'Super Admin',
      description: null,
      isSystem: true,
      createdAt: now,
      updatedAt: now,
    };
    const systemPerm = {
      id: 'perm-1',
      key: 'clients:read',
      module: 'clients',
      description: null,
    };
    const auditRecord = vi.fn();

    const nonSaSource = createDataSourceMock([
      { getRawOne: superAdminRow },
      { getRawMany: [{ roleId: 'role-sa', ...systemPerm }] },
    ]);
    const nonSaService = new RolesService(
      nonSaSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      nonSaService.update('role-sa', { displayName: 'Hacked' }, makeActor(), META),
    ).rejects.toThrow(ForbiddenException);

    const renameSysSource = createDataSourceMock([
      { getRawOne: { ...superAdminRow, name: 'viewer' } },
      { getRawMany: [{ roleId: 'role-sa', ...systemPerm }] },
    ]);
    const renameSysService = new RolesService(
      renameSysSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      renameSysService.update(
        'role-sa',
        { name: 'renamed_viewer' },
        makeActor({ roles: ['super_admin'] }),
        META,
      ),
    ).rejects.toThrow(ConflictException);

    const stripPermSource = createDataSourceMock([
      { getRawOne: superAdminRow },
      { getRawMany: [{ roleId: 'role-sa', ...systemPerm }] },
    ]);
    const stripPermService = new RolesService(
      stripPermSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      stripPermService.update(
        'role-sa',
        { permissionIds: [] },
        makeActor({ roles: ['super_admin'], permissions: ['clients:read'] }),
        META,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('remove blocks system or assigned roles and deletes unused non-system roles', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const baseRole = {
      id: 'role-1',
      name: 'viewer',
      displayName: 'Viewer',
      description: null,
      isSystem: true,
      createdAt: now,
      updatedAt: now,
    };
    const auditRecord = vi.fn().mockResolvedValue(undefined);

    const sysSource = createDataSourceMock([
      { getRawOne: baseRole },
      { getRawMany: [] },
    ]);
    const sysService = new RolesService(
      sysSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(sysService.remove('role-1', makeActor(), META)).rejects.toThrow(
      ConflictException,
    );

    const inUseSource = createDataSourceMock([
      { getRawOne: { ...baseRole, isSystem: false } },
      { getRawMany: [] },
      { getRawOne: { total: '2' } },
    ]);
    const inUseService = new RolesService(
      inUseSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(inUseService.remove('role-1', makeActor(), META)).rejects.toThrow(
      ConflictException,
    );

    const freeSource = createDataSourceMock(
      [
        { getRawOne: { ...baseRole, isSystem: false } },
        { getRawMany: [] },
        { getRawOne: { total: '0' } },
      ],
      [{}],
    );
    const freeService = new RolesService(
      freeSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(freeService.remove('role-1', makeActor(), META)).resolves.toEqual({
      success: true,
    });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ROLE_DELETED', resourceId: 'role-1' }),
      expect.anything(),
    );
  });

  it('assertAssignableRoles enforces missing role 422, super_admin guard, and permission subset 403', async () => {
    const auditRecord = vi.fn();
    const emptyService = new RolesService(
      createDataSourceMock([]).dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(emptyService.assertAssignableRoles([], makeActor())).resolves.toEqual(
      [],
    );

    const missingSource = createDataSourceMock([{ getRawMany: [] }]);
    const missingService = new RolesService(
      missingSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      missingService.assertAssignableRoles(['role-x'], makeActor()),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.VALIDATION_ERROR },
    });

    const saSource = createDataSourceMock([
      {
        getRawMany: [
          { id: 'role-sa', name: 'super_admin', displayName: 'Super Admin' },
        ],
      },
    ]);
    const saService = new RolesService(
      saSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      saService.assertAssignableRoles(['role-sa'], makeActor()),
    ).rejects.toThrow(ForbiddenException);

    const escPermSource = createDataSourceMock([
      {
        getRawMany: [{ id: 'role-ops', name: 'ops', displayName: 'Ops' }],
      },
      {
        getRawMany: [
          {
            roleId: 'role-ops',
            id: 'perm-1',
            key: 'reports:export',
            module: 'reports',
            description: null,
          },
        ],
      },
    ]);
    const escPermService = new RolesService(
      escPermSource.dataSource,
      { record: auditRecord } as unknown as AuditService,
      createI18nMock(),
    );
    await expect(
      escPermService.assertAssignableRoles(['role-ops'], makeActor()),
    ).rejects.toThrow(ForbiddenException);
  });
});
