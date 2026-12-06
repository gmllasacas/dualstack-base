import { UnprocessableEntityException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import { ConfigurationService } from './configuration.service.js';

const ACTOR: AuthenticatedUser = {
  id: 'user-admin',
  email: 'admin@example.com',
  firstName: 'Standard',
  lastName: 'Admin',
  status: 'active',
  tokenVersion: 1,
  roles: ['admin'],
  permissions: ['configuration:read', 'configuration:update'],
};

const META: RequestMetadata = {
  ipAddress: '127.0.0.1',
  userAgent: 'vitest',
  requestId: 'req-1',
};

function createDataSourceMock(rows: unknown[]) {
  const qb = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue({ affected: 1 }),
    getRawMany: vi.fn().mockResolvedValue(rows),
  };

  return {
    createQueryBuilder: vi.fn(() => qb),
    transaction: vi.fn(async (cb: (mgr: unknown) => Promise<unknown>) =>
      cb({ createQueryBuilder: vi.fn(() => qb) }),
    ),
  } as unknown as DataSource;
}

describe('ConfigurationService', () => {
  it('returns public branding keys in camelCase', async () => {
    const ds = createDataSourceMock([
      { key: 'site.title', value: 'Acme Portal' },
      { key: 'site.icon', value: '/icon.svg' },
      { key: 'site.logo', value: 'https://cdn.example.com/logo.png' },
    ]);
    const audit = { record: vi.fn() } as unknown as AuditService;
    const service = new ConfigurationService(ds, audit);

    const pub = await service.getPublic();
    expect(pub).toMatchObject({
      siteTitle: 'Acme Portal',
      siteSubtitle: 'Admin Console',
      siteIcon: '/icon.svg',
      siteLogo: 'https://cdn.example.com/logo.png',
      generalTimezone: 'UTC',
      generalDateFormat: 'YYYY-MM-DD',
      generalDefaultPageSize: '20',
      systemMaintenanceMode: 'false',
      securityPasswordMinLength: '10',
    });
  });

  it('rejects unknown keys and unsafe javascript: URLs with 422', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    const ds = createDataSourceMock([
      {
        id: 'cfg-1',
        key: 'site.icon',
        value: '/favicon.ico',
        valueType: 'url',
        group: 'branding',
        description: null,
        isPublic: true,
        updatedBy: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    const audit = { record: vi.fn() } as unknown as AuditService;
    const service = new ConfigurationService(ds, audit);

    await expect(
      service.update(
        {
          entries: [
            { key: 'site.icon', value: 'javascript:alert(1)' },
            { key: 'unknown.key', value: 'x' },
          ],
        },
        ACTOR,
        META,
      ),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('updates valid entries and records CONFIGURATION_UPDATED audit diff', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    const ds = createDataSourceMock([
      {
        id: 'cfg-1',
        key: 'site.title',
        value: 'Project Base',
        valueType: 'string',
        group: 'branding',
        description: null,
        isPublic: true,
        updatedBy: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const audit = { record: auditRecord } as unknown as AuditService;
    const service = new ConfigurationService(ds, audit);

    await service.update(
      { entries: [{ key: 'site.title', value: 'Acme Portal' }] },
      ACTOR,
      META,
    );

    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CONFIGURATION_UPDATED',
        resourceType: 'configuration',
        changes: {
          before: { 'site.title': 'Project Base' },
          after: { 'site.title': 'Acme Portal' },
        },
      }),
      expect.anything(),
    );
  });
});
