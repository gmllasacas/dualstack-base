import * as fs from 'node:fs';
import * as path from 'node:path';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import type { AppEnv } from '../../config/env.validation.js';
import { createReportFileWriter, type ReportFileWriter } from './report-writers.util.js';
import {
  REPORT_EXPORTS_QUEUE,
  type ReportExportJobPayload,
  type ReportExportType,
} from './reports.constants.js';
import { ReportsService } from './reports.service.js';

const HEADERS_BY_TYPE: Record<ReportExportType, string[]> = {
  users_summary: [
    'ID',
    'Email',
    'First Name',
    'Last Name',
    'Status',
    'Roles',
    'Last Login At',
    'Created At',
  ],
  audit_logs: [
    'ID',
    'Action',
    'Resource Type',
    'Resource ID',
    'Actor Email',
    'IP Address',
    'Request ID',
    'Created At',
  ],
};

const TITLE_BY_TYPE: Record<ReportExportType, string> = {
  users_summary: 'Users Summary Report',
  audit_logs: 'Audit Logs Report',
};

@Processor(REPORT_EXPORTS_QUEUE)
export class ReportsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReportsProcessor.name);

  constructor(
    private readonly reportsService: ReportsService,
    private readonly configService: ConfigService<AppEnv, true>,
  ) {
    super();
  }

  async process(job: Job<ReportExportJobPayload>): Promise<void> {
    const { exportId } = job.data;
    const spec = await this.reportsService.findExportForProcessing(exportId);
    if (!spec) {
      return;
    }

    await this.reportsService.markExportProcessing(exportId);

    const exportDir = path.resolve(
      this.configService.get('STORAGE_EXPORT_PATH', { infer: true }),
    );
    const fileName = `report-${exportId}.${spec.format}`;
    const fullPath = path.join(exportDir, fileName);

    let writer: ReportFileWriter | null = null;
    try {
      fs.mkdirSync(exportDir, { recursive: true });
      writer = createReportFileWriter(
        spec.format,
        fullPath,
        TITLE_BY_TYPE[spec.type],
        HEADERS_BY_TYPE[spec.type],
      );

      for await (const batch of this.reportsService.streamRowsForExport(
        spec.type,
        spec.filters,
      )) {
        await writer.writeBatch(batch);
      }

      await writer.finish();
      await this.reportsService.markExportCompleted(exportId, fileName, fileName);
    } catch (error) {
      if (writer) {
        await writer.abort();
      }
      fs.rmSync(fullPath, { force: true });
      const message =
        error instanceof Error ? error.message : 'Export generation failed';
      this.logger.error({ err: error, exportId }, 'Report export failed');
      await this.reportsService.markExportFailed(exportId, message);
    }
  }
}
