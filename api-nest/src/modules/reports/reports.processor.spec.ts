import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import type { AppEnv } from '../../config/env.validation.js';
import type { ReportExportJobPayload } from './reports.constants.js';
import { ReportsProcessor } from './reports.processor.js';
import type { ReportsService } from './reports.service.js';

describe('ReportsProcessor', () => {
  it('streams chunks to file and transitions status from processing to completed', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-proc-ok-'));
    try {
      const markExportProcessing = vi.fn().mockResolvedValue(undefined);
      const markExportCompleted = vi.fn().mockResolvedValue(undefined);
      const markExportFailed = vi.fn().mockResolvedValue(undefined);
      const findExportForProcessing = vi.fn().mockResolvedValue({
        id: 'exp-ok',
        type: 'audit_logs',
        format: 'csv',
        filters: null,
      });
      async function* streamRowsForExport() {
        await Promise.resolve();
        yield [
          ['id-1', '=EVIL()', 'client', 'c-1', 'a@b.c', '127.0.0.1', 'req-1', '2026-11-29T00:00:00.000Z'],
        ];
      }

      const reportsService = {
        findExportForProcessing,
        markExportProcessing,
        markExportCompleted,
        markExportFailed,
        streamRowsForExport,
      } as unknown as ReportsService;
      const configService = {
        get: vi.fn().mockReturnValue(tempDir),
      } as unknown as ConfigService<AppEnv, true>;

      const processor = new ReportsProcessor(reportsService, configService);
      await processor.process({
        data: { exportId: 'exp-ok' },
      } as Job<ReportExportJobPayload>);

      expect(markExportProcessing).toHaveBeenCalledWith('exp-ok');
      expect(markExportCompleted).toHaveBeenCalledWith(
        'exp-ok',
        'report-exp-ok.csv',
        'report-exp-ok.csv',
      );
      expect(markExportFailed).not.toHaveBeenCalled();

      const written = fs.readFileSync(
        path.join(tempDir, 'report-exp-ok.csv'),
        'utf8',
      );
      expect(written).toContain("'=EVIL()");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('marks export failed with error message when streaming throws', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-proc-fail-'));
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    try {
      const markExportProcessing = vi.fn().mockResolvedValue(undefined);
      const markExportCompleted = vi.fn().mockResolvedValue(undefined);
      const markExportFailed = vi.fn().mockResolvedValue(undefined);
      const findExportForProcessing = vi.fn().mockResolvedValue({
        id: 'exp-fail',
        type: 'users_summary',
        format: 'csv',
        filters: null,
      });
      async function* streamRowsForExport() {
        await Promise.resolve();
        yield [];
        throw new Error('DB read error');
      }

      const reportsService = {
        findExportForProcessing,
        markExportProcessing,
        markExportCompleted,
        markExportFailed,
        streamRowsForExport,
      } as unknown as ReportsService;
      const configService = {
        get: vi.fn().mockReturnValue(tempDir),
      } as unknown as ConfigService<AppEnv, true>;

      const processor = new ReportsProcessor(reportsService, configService);
      await processor.process({
        data: { exportId: 'exp-fail' },
      } as Job<ReportExportJobPayload>);

      expect(markExportProcessing).toHaveBeenCalledWith('exp-fail');
      expect(markExportCompleted).not.toHaveBeenCalled();
      expect(markExportFailed).toHaveBeenCalledWith('exp-fail', 'DB read error');
    } finally {
      errorSpy.mockRestore();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
