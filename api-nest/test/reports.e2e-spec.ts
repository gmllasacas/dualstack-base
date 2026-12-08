import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { generateUuidV7 } from '../src/common/utils/uuid.util.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  bootE2eApp,
  buildTestRawEnv,
  resetAndSeedTestRows,
} from './test-db.js';

describe('Reports & Exports Module (e2e)', () => {
  let app: NestExpressApplication;
  let exportDir: string;
  let rawEnv: Record<string, string>;

  beforeAll(async () => {
    exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-e2e-exports-'));
    rawEnv = buildTestRawEnv({
      STORAGE_EXPORT_PATH: exportDir,
      REPORT_MAX_DAYS: '30',
      REPORT_MAX_ROWS: '5',
    });
    await resetAndSeedTestRows(rawEnv);
    const cfgDs = new DataSource(createDataSourceOptions(rawEnv));
    await cfgDs.initialize();
    try {
      await cfgDs.query(
        "UPDATE configurations SET value = '30' WHERE key = 'reports.max_days'",
      );
      await cfgDs.query(
        "UPDATE configurations SET value = '5' WHERE key = 'reports.max_rows'",
      );
    } finally {
      await cfgDs.destroy();
    }
    app = await bootE2eApp({
      STORAGE_EXPORT_PATH: exportDir,
      REPORT_MAX_DAYS: '30',
      REPORT_MAX_ROWS: '5',
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (exportDir) {
      fs.rmSync(exportDir, { recursive: true, force: true });
    }
  });

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  async function pollUntilCompleted(
    token: string,
    exportId: string,
  ): Promise<Record<string, unknown>> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/reports/exports/${exportId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const status = res.body.data.status as string;
      if (status === 'completed') {
        return res.body.data as Record<string, unknown>;
      }
      if (status === 'failed') {
        throw new Error(
          `Export ${exportId} failed: ${String(res.body.data.errorMessage)}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error(`Timed out waiting for export ${exportId} to complete`);
  }

  it('enforces summary bounds, cross-module permissions, IDOR ownership, and 409 uncompleted download', async () => {
    await request(app.getHttpServer()).get('/api/v1/reports/summary').expect(401);

    const adminToken = await login('admin@example.com', 'ChangeMe12345!');

    const permissionsRes = await request(app.getHttpServer())
      .get('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const permIdByKey = new Map<string, string>(
      (permissionsRes.body.data as Array<{ id: string; key: string }>).map(
        (p) => [p.key, p.id],
      ),
    );

    const rolesRes = await request(app.getHttpServer())
      .get('/api/v1/roles?search=viewer')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const viewerRoleId = rolesRes.body.data[0].id as string;

    const reporterRoleRes = await request(app.getHttpServer())
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'users_reporter',
        displayName: 'Users Reporter',
        permissionIds: [
          permIdByKey.get('reports:read')!,
          permIdByKey.get('reports:export')!,
          permIdByKey.get('users:read')!,
        ],
      })
      .expect(201);
    const reporterRoleId = reporterRoleRes.body.data.id as string;

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'viewer-reports@example.com',
        password: 'ViewerPassword123!',
        firstName: 'Viewer',
        lastName: 'User',
        roleIds: [viewerRoleId],
      })
      .expect(201);

    const reporterUserRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'reporter-only@example.com',
        password: 'ReporterPassword123!',
        firstName: '=SUM(1,2)',
        lastName: '+cmd',
        roleIds: [reporterRoleId],
      })
      .expect(201);
    const reporterUserId = reporterUserRes.body.data.id as string;

    const viewerToken = await login(
      'viewer-reports@example.com',
      'ViewerPassword123!',
    );
    const reporterToken = await login(
      'reporter-only@example.com',
      'ReporterPassword123!',
    );

    // Viewer can read summary & list (empty) but cannot create exports.
    const summaryRes = await request(app.getHttpServer())
      .get('/api/v1/reports/summary')
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(200);
    expect(summaryRes.body.data.users.total).toBeGreaterThanOrEqual(3);
    expect(summaryRes.body.data.audit.totalEvents).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ type: 'users_summary', format: 'csv' })
      .expect(403);

    // REPORT_MAX_DAYS=30 enforced on both summary and exports.
    await request(app.getHttpServer())
      .get(
        '/api/v1/reports/summary?from=2026-09-01T00:00:00.000Z&to=2026-11-29T00:00:00.000Z',
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(422);

    await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'users_summary',
        format: 'csv',
        filters: {
          from: '2026-09-01T00:00:00.000Z',
          to: '2026-11-29T00:00:00.000Z',
        },
      })
      .expect(422);

    // Cross-module guard: reporter has users:read but NOT audit:read.
    await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({ type: 'audit_logs', format: 'csv' })
      .expect(403);

    // Reporter can queue users_summary export, and admin cannot access it (IDOR protection).
    const createdExportRes = await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({ type: 'users_summary', format: 'csv' })
      .expect(202);
    const reporterExportId = createdExportRes.body.data.id as string;

    await pollUntilCompleted(reporterToken, reporterExportId);

    const adminListRes = await request(app.getHttpServer())
      .get('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminListRes.body.data).toEqual([]);

    await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${reporterExportId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${reporterExportId}/download`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    // Non-completed export download returns 409 CONFLICT.
    const ds = new DataSource(createDataSourceOptions(rawEnv));
    await ds.initialize();
    const pendingExportId = generateUuidV7();
    try {
      const pendingStatus = (await ds.query(
        "SELECT id FROM statuses WHERE entity_type = 'report_export' AND code = 'pending'",
      )) as Array<{ id: string }>;
      const now = new Date();
      await ds
        .createQueryBuilder()
        .insert()
        .into('report_exports')
        .values({
          id: pendingExportId,
          type: 'users_summary',
          format: 'csv',
          filters: null,
          status_id: pendingStatus[0]!.id,
          requested_by: reporterUserId,
          created_at: now,
          updated_at: now,
        })
        .execute();
    } finally {
      await ds.destroy();
    }

    await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${pendingExportId}/download`)
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(409);
  });

  it('processes CSV (neutralized + row-capped), XLSX, and PDF exports via BullMQ and streams downloads', async () => {
    const adminToken = await login('admin@example.com', 'ChangeMe12345!');

    // Create 6 users total so REPORT_MAX_ROWS=5 is exercised cleanly.
    for (let i = 0; i < 3; i += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: `cap-user-${i}@example.com`,
          password: 'CapPassword123!',
          firstName: i === 2 ? '=SUM(1,2)' : `Cap${i}`,
          lastName: i === 2 ? '+cmd' : 'Tester',
        })
        .expect(201);
    }

    // 1) CSV export of users_summary (checks formula neutralization & REPORT_MAX_ROWS cap).
    const csvReq = await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'users_summary', format: 'csv' })
      .expect(202);
    const csvId = csvReq.body.data.id as string;
    const csvCompleted = await pollUntilCompleted(adminToken, csvId);
    expect(csvCompleted.fileName).toBe(`report-${csvId}.csv`);

    const csvDownload = await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${csvId}/download`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(csvDownload.headers['content-type']).toContain('text/csv');
    expect(csvDownload.headers['content-disposition']).toContain(
      `attachment; filename="report-${csvId}.csv"`,
    );

    const lines = csvDownload.text.trim().split('\n');
    expect(lines).toHaveLength(6); // 1 header + 5 capped rows
    expect(csvDownload.text).toContain("'=SUM(1,2)");
    expect(csvDownload.text).toContain("'+cmd");

    // 2) XLSX export of users_summary.
    const xlsxReq = await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'users_summary', format: 'xlsx' })
      .expect(202);
    const xlsxId = xlsxReq.body.data.id as string;
    await pollUntilCompleted(adminToken, xlsxId);

    const binaryParser = (
      res: request.Response,
      callback: (err: Error | null, body: Buffer) => void,
    ) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer | string) => {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      });
      res.on('end', () => callback(null, Buffer.concat(chunks)));
      res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
    };

    const xlsxDownload = await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${xlsxId}/download`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser)
      .expect(200);
    expect(xlsxDownload.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect((xlsxDownload.body as Buffer).subarray(0, 2).toString('utf8')).toBe(
      'PK',
    );

    // 3) PDF export of audit_logs.
    const pdfReq = await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'audit_logs',
        format: 'pdf',
        filters: { resourceType: 'report_export' },
      })
      .expect(202);
    const pdfId = pdfReq.body.data.id as string;
    await pollUntilCompleted(adminToken, pdfId);

    const pdfDownload = await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${pdfId}/download`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser)
      .expect(200);
    expect(pdfDownload.headers['content-type']).toContain('application/pdf');
    expect((pdfDownload.body as Buffer).subarray(0, 5).toString('utf8')).toBe(
      '%PDF-',
    );

    // Audit trail captures request and download events.
    const auditRes = await request(app.getHttpServer())
      .get(`/api/v1/audit-logs?resourceType=report_export&resourceId=${csvId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const actions = (auditRes.body.data as Array<{ action: string }>).map(
      (item) => item.action,
    );
    expect(actions).toContain('REPORT_EXPORT_REQUESTED');
    expect(actions).toContain('REPORT_EXPORT_DOWNLOADED');
  });
});
