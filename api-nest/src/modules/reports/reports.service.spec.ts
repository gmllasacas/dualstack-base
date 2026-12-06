import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import type { DataSource } from 'typeorm';
import type { I18nService } from '../../common/i18n/i18n.service.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/types/auth.types.js';
import type { ConfigurationService } from '../configuration/configuration.service.js';
import type { StatusesService } from '../statuses/statuses.service.js';
import {
  escapeHtml,
  formatCsvRow,
  sanitizePdfText,
  sanitizeSpreadsheetCell,
} from './report-writers.util.js';
import type { ReportExportJobPayload } from './reports.constants.js';
import { ReportsService } from './reports.service.js';

interface QbStep {
  getRawOne?: unknown;
  getRawMany?: unknown[];
  onAndWhere?: ReturnType<typeof vi.fn>;
}

function createMockQb(step: QbStep = {}) {
  const qb = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: step.onAndWhere ?? vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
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
  return {
    options: { type: 'postgres' },
    manager: {
      createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    },
    createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    transaction: vi.fn(
      async (cb: (manager: typeof txManager) => Promise<unknown>) =>
        cb(txManager),
    ),
  } as unknown as DataSource;
}

const META: RequestMetadata = {
  requestId: 'req-1',
  ipAddress: '127.0.0.1',
  userAgent: 'vitest',
};

function makeActor(permissions: string[]): AuthenticatedUser {
  return {
    id: 'actor-1',
    email: 'actor@example.com',
    firstName: 'Report',
    lastName: 'Actor',
    status: 'active',
    tokenVersion: 1,
    lastLoginAt: null,
    roles: ['reporter'],
    permissions,
  };
}

function makeDeps(exportPath: string, maxDays = 90) {
  const configGet = vi.fn((key: keyof AppEnv) => {
    if (key === 'STORAGE_EXPORT_PATH') return exportPath;
    return undefined;
  });
  const configurationService = {
    getNumber: vi.fn(async (key: string, defaultValue: number) => {
      if (key === 'reports.max_days') return maxDays;
      if (key === 'reports.max_rows') return 50000;
      return defaultValue;
    }),
    getValue: vi.fn(async (_key: string, defaultValue: string | null = null) => defaultValue),
  } as unknown as ConfigurationService;
  const resolveStatusId = vi
    .fn()
    .mockResolvedValue({ id: 'status-pending', code: 'pending' });
  const auditRecord = vi.fn().mockResolvedValue('audit-1');
  const queueAdd = vi.fn().mockResolvedValue({ id: 'job-1' });
  const translate = vi.fn((key: string) => key);

  return {
    configService: { get: configGet } as unknown as ConfigService<AppEnv, true>,
    configurationService,
    statusesService: { resolveStatusId } as unknown as StatusesService,
    auditService: { record: auditRecord } as unknown as AuditService,
    i18n: { translate } as unknown as I18nService,
    exportsQueue: { add: queueAdd } as unknown as Queue<ReportExportJobPayload>,
    resolveStatusId,
    auditRecord,
    queueAdd,
  };
}

describe('Report writers & ReportsService', () => {
  it('neutralizes CSV/XLSX formula prefixes and escapes HTML/PDF control characters', () => {
    expect(sanitizeSpreadsheetCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell('@SUM(1)')).toBe("'@SUM(1)");
    expect(sanitizeSpreadsheetCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeSpreadsheetCell('\r=1+1')).toBe("'\r=1+1");
    expect(sanitizeSpreadsheetCell('safe "quoted"')).toBe('safe "quoted"');

    expect(formatCsvRow(['=1+1', 'hello "world"', null])).toBe(
      '"\'=1+1","hello ""world""",""\n',
    );
    expect(escapeHtml('<script>"alert(\'x\')" & </script>')).toBe(
      '&lt;script&gt;&quot;alert(&#39;x&#39;)&quot; &amp; &lt;/script&gt;',
    );
    expect(sanitizePdfText('Hello\nWorld\u0007!')).toBe('Hello World !');
  });

  it('resolveValidatedRange rejects inverted ranges and ranges exceeding reports.max_days', async () => {
    const deps = makeDeps(os.tmpdir(), 30);
    const service = new ReportsService(
      createDataSourceMock([]),
      deps.configService,
      deps.statusesService,
      deps.auditService,
      deps.i18n,
      deps.exportsQueue,
      deps.configurationService,
    );

    await expect(
      service.resolveValidatedRange(
        '2026-11-29T00:00:00.000Z',
        '2026-11-20T00:00:00.000Z',
        false,
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    await expect(
      service.resolveValidatedRange(
        '2026-10-01T00:00:00.000Z',
        '2026-11-29T00:00:00.000Z',
        false,
      ),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('createExport enforces cross-module permissions and enqueues BullMQ job', async () => {
    const deps = makeDeps(os.tmpdir(), 90);
    const noUsersPermService = new ReportsService(
      createDataSourceMock([]),
      deps.configService,
      deps.statusesService,
      deps.auditService,
      deps.i18n,
      deps.exportsQueue,
    );

    await expect(
      noUsersPermService.createExport(
        { type: 'users_summary', format: 'csv' },
        makeActor(['reports:export']),
        META,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      noUsersPermService.createExport(
        { type: 'audit_logs', format: 'csv' },
        makeActor(['reports:export', 'users:read']),
        META,
      ),
    ).rejects.toThrow(ForbiddenException);

    const now = new Date('2026-11-29T12:00:00.000Z');
    const okDeps = makeDeps(os.tmpdir(), 90);
    const okService = new ReportsService(
      createDataSourceMock(
        [
          {
            getRawOne: {
              id: 'exp-1',
              type: 'audit_logs',
              format: 'csv',
              filters: null,
              status: 'pending',
              filePath: null,
              fileName: null,
              errorMessage: null,
              requestedBy: 'actor-1',
              completedAt: null,
              createdAt: now,
              updatedAt: now,
            },
          },
        ],
        [{}],
      ),
      okDeps.configService,
      okDeps.statusesService,
      okDeps.auditService,
      okDeps.i18n,
      okDeps.exportsQueue,
    );

    const created = await okService.createExport(
      { type: 'audit_logs', format: 'csv' },
      makeActor(['reports:export', 'audit:read']),
      META,
    );

    expect(created.status).toBe('pending');
    expect(okDeps.queueAdd).toHaveBeenCalledWith(
      'generate_report_export',
      { exportId: expect.any(String) },
      expect.objectContaining({ jobId: expect.any(String) }),
    );
    expect(okDeps.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REPORT_EXPORT_REQUESTED' }),
      expect.anything(),
    );
  });

  it('prepareDownload enforces completion status, STORAGE_EXPORT_PATH containment, and streams completed files', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-reports-unit-'));
    const outsideFile = path.join(os.tmpdir(), `outside-${Date.now()}.csv`);
    fs.writeFileSync(outsideFile, 'secret', 'utf8');
    const insideName = 'report-safe.csv';
    const insideFile = path.join(tempDir, insideName);
    fs.writeFileSync(insideFile, '"id"\n"1"\n', 'utf8');

    try {
      const now = new Date('2026-11-29T12:00:00.000Z');
      const baseRow = {
        id: 'exp-1',
        type: 'users_summary',
        format: 'csv',
        filters: null,
        status: 'pending',
        filePath: null,
        fileName: null,
        errorMessage: null,
        requestedBy: 'actor-1',
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const pendingDeps = makeDeps(tempDir);
      const pendingService = new ReportsService(
        createDataSourceMock([{ getRawOne: baseRow }]),
        pendingDeps.configService,
        pendingDeps.statusesService,
        pendingDeps.auditService,
        pendingDeps.i18n,
        pendingDeps.exportsQueue,
      );
      await expect(
        pendingService.prepareDownload('exp-1', makeActor(['reports:export']), META),
      ).rejects.toThrow(ConflictException);

      const traversalDeps = makeDeps(tempDir);
      const traversalService = new ReportsService(
        createDataSourceMock([
          {
            getRawOne: {
              ...baseRow,
              status: 'completed',
              filePath: path.relative(tempDir, outsideFile),
              fileName: 'outside.csv',
              completedAt: now,
            },
          },
        ]),
        traversalDeps.configService,
        traversalDeps.statusesService,
        traversalDeps.auditService,
        traversalDeps.i18n,
        traversalDeps.exportsQueue,
      );
      await expect(
        traversalService.prepareDownload(
          'exp-1',
          makeActor(['reports:export']),
          META,
        ),
      ).rejects.toThrow(ForbiddenException);

      const okDeps = makeDeps(tempDir);
      const okService = new ReportsService(
        createDataSourceMock([
          {
            getRawOne: {
              ...baseRow,
              status: 'completed',
              filePath: insideName,
              fileName: insideName,
              completedAt: now,
            },
          },
        ]),
        okDeps.configService,
        okDeps.statusesService,
        okDeps.auditService,
        okDeps.i18n,
        okDeps.exportsQueue,
      );
      const payload = await okService.prepareDownload(
        'exp-1',
        makeActor(['reports:export']),
        META,
      );
      payload.file.getStream().destroy();

      expect(payload.contentType).toBe('text/csv; charset=utf-8');
      expect(payload.fileName).toBe(insideName);
      expect(okDeps.auditRecord).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'REPORT_EXPORT_DOWNLOADED' }),
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
      fs.rmSync(outsideFile, { force: true });
    }
  });

  it('streamRowsForExport paginates via id keyset cursor across multiple chunks', async () => {
    const firstBatchRows = Array.from({ length: 500 }, (_, i) => ({
      id: `id-${500 - i}`,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'user',
      resourceId: null,
      actorEmail: 'admin@example.com',
      ipAddress: '127.0.0.1',
      requestId: 'req-1',
      createdAt: new Date('2026-11-30T00:00:00.000Z'),
    }));
    const secondBatchRows = [
      {
        id: 'id-0',
        action: 'AUTH_LOGOUT',
        resourceType: 'user',
        resourceId: null,
        actorEmail: 'admin@example.com',
        ipAddress: '127.0.0.1',
        requestId: 'req-2',
        createdAt: new Date('2026-11-30T00:00:00.000Z'),
      },
    ];
    const firstAndWhere = vi.fn().mockReturnThis();
    const secondAndWhere = vi.fn().mockReturnThis();
    const deps = makeDeps(os.tmpdir());
    const service = new ReportsService(
      createDataSourceMock([
        { getRawMany: firstBatchRows, onAndWhere: firstAndWhere },
        { getRawMany: secondBatchRows, onAndWhere: secondAndWhere },
      ]),
      deps.configService,
      deps.statusesService,
      deps.auditService,
      deps.i18n,
      deps.exportsQueue,
    );

    const batches: unknown[][][] = [];
    for await (const batch of service.streamRowsForExport('audit_logs', null)) {
      batches.push(batch);
    }

    expect(batches).toHaveLength(2);
    expect(batches[0]).toHaveLength(500);
    expect(batches[1]).toHaveLength(1);
    expect(firstAndWhere).not.toHaveBeenCalled();
    expect(secondAndWhere).toHaveBeenCalledWith('al.id < :cursorId', {
      cursorId: 'id-1',
    });
  });
});
