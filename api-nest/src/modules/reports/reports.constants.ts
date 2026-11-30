export const REPORT_EXPORTS_QUEUE = 'report_exports';
export const REPORT_EXPORT_JOB = 'generate_report_export';

export const REPORT_EXPORT_TYPES = ['users_summary', 'audit_logs'] as const;
export type ReportExportType = (typeof REPORT_EXPORT_TYPES)[number];

export const REPORT_EXPORT_FORMATS = ['csv', 'xlsx', 'pdf'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

export interface ReportExportJobPayload {
  exportId: string;
}
