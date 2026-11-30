import * as fs from 'node:fs';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { ReportExportFormat } from './reports.constants.js';

const FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r]/;

export interface ReportFileWriter {
  writeBatch(rows: unknown[][]): Promise<void>;
  finish(): Promise<void>;
  abort(): Promise<void>;
}

function stringifyReportValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return '';
}

/**
 * Neutralizes CSV/XLSX formula injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`)
 * by prepending a single quote (`'`), matching CONTRACT.md & OWASP guidance.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  const raw = stringifyReportValue(value);
  return FORMULA_PREFIX_PATTERN.test(raw) ? `'${raw}` : raw;
}

/** Formats a single RFC 4180 CSV line with spreadsheet formula neutralization. */
export function formatCsvRow(cells: unknown[]): string {
  const escaped = cells.map((cell) => {
    const safe = sanitizeSpreadsheetCell(cell);
    return `"${safe.replaceAll('"', '""')}"`;
  });
  return `${escaped.join(',')}\n`;
}

/** Escapes HTML special characters for safe template rendering. */
export function escapeHtml(value: unknown): string {
  return stringifyReportValue(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Normalizes text written into PDFKit documents, stripping control characters. */
export function sanitizePdfText(value: unknown): string {
  const raw = stringifyReportValue(value);
  let out = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    out += code < 32 || code === 127 ? ' ' : ch;
  }
  return out.trim();
}

function writeStreamChunk(stream: fs.WriteStream, chunk: string): Promise<void> {
  if (stream.write(chunk, 'utf8')) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      stream.off('drain', onDrain);
      stream.off('error', onError);
    };
    stream.once('drain', onDrain);
    stream.once('error', onError);
  });
}

function destroyStreamCleanly(stream: fs.WriteStream): Promise<void> {
  if (stream.destroyed) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => resolve();
    stream.once('close', done);
    stream.once('error', done);
    stream.destroy();
  });
}

function createCsvWriter(outputPath: string, headers: string[]): ReportFileWriter {
  const stream = fs.createWriteStream(outputPath, { encoding: 'utf8' });
  let headerWritten = false;

  return {
    async writeBatch(rows: unknown[][]): Promise<void> {
      if (!headerWritten) {
        headerWritten = true;
        await writeStreamChunk(stream, formatCsvRow(headers));
      }
      if (rows.length === 0) {
        return;
      }
      const chunk = rows.map((row) => formatCsvRow(row)).join('');
      await writeStreamChunk(stream, chunk);
    },
    async finish(): Promise<void> {
      if (!headerWritten) {
        headerWritten = true;
        await writeStreamChunk(stream, formatCsvRow(headers));
      }
      await new Promise<void>((resolve, reject) => {
        stream.once('finish', () => resolve());
        stream.once('error', (error) => reject(error));
        stream.end();
      });
    },
    async abort(): Promise<void> {
      await destroyStreamCleanly(stream);
    },
  };
}

function createXlsxWriter(
  outputPath: string,
  title: string,
  headers: string[],
): ReportFileWriter {
  const stream = fs.createWriteStream(outputPath);
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: false,
  });
  const worksheet = workbook.addWorksheet(title.slice(0, 31) || 'Report');
  worksheet.addRow(headers.map((h) => sanitizeSpreadsheetCell(h))).commit();

  return {
    async writeBatch(rows: unknown[][]): Promise<void> {
      for (const row of rows) {
        worksheet.addRow(row.map((cell) => sanitizeSpreadsheetCell(cell))).commit();
      }
    },
    async finish(): Promise<void> {
      worksheet.commit();
      await workbook.commit();
    },
    async abort(): Promise<void> {
      await destroyStreamCleanly(stream);
    },
  };
}

function createPdfWriter(
  outputPath: string,
  title: string,
  headers: string[],
): ReportFileWriter {
  const doc = new PDFDocument({ margin: 36, size: 'A4' });
  const stream = fs.createWriteStream(outputPath);
  const donePromise = new Promise<void>((resolve, reject) => {
    stream.once('finish', () => resolve());
    stream.once('error', (error) => reject(error));
    doc.once('error', (error) => reject(error));
  });

  doc.pipe(stream);
  doc.fontSize(14).text(sanitizePdfText(title));
  doc.moveDown(0.5);
  doc
    .fontSize(9)
    .text(headers.map((header) => sanitizePdfText(header)).join(' | '));
  doc.moveDown(0.4);

  return {
    async writeBatch(rows: unknown[][]): Promise<void> {
      for (const row of rows) {
        const line = row.map((cell) => sanitizePdfText(cell)).join(' | ');
        doc.fontSize(8).text(line);
      }
    },
    async finish(): Promise<void> {
      doc.end();
      await donePromise;
    },
    async abort(): Promise<void> {
      await destroyStreamCleanly(stream);
    },
  };
}

export function createReportFileWriter(
  format: ReportExportFormat,
  outputPath: string,
  title: string,
  headers: string[],
): ReportFileWriter {
  if (format === 'csv') {
    return createCsvWriter(outputPath, headers);
  }
  if (format === 'xlsx') {
    return createXlsxWriter(outputPath, title, headers);
  }
  return createPdfWriter(outputPath, title, headers);
}
