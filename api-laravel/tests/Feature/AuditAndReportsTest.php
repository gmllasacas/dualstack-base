<?php

namespace Tests\Feature;

use App\Jobs\GenerateReportExportJob;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Status;
use App\Models\User;
use App\Services\AuditService;
use App\Services\AuthService;
use App\Services\JwtService;
use App\Services\ReportService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class AuditAndReportsTest extends TestCase
{
    use RefreshDatabase;

    private string $tempExportDir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tempExportDir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'arm-exports-'.uniqid('', true);
        @mkdir($this->tempExportDir, 0775, true);
        config(['contract.storage_export_path' => $this->tempExportDir]);
    }

    protected function tearDown(): void
    {
        @array_map('unlink', glob($this->tempExportDir.DIRECTORY_SEPARATOR.'*') ?: []);
        @rmdir($this->tempExportDir);
        parent::tearDown();
    }

    private function adminToken(): array
    {
        $this->seed(DatabaseSeeder::class);
        $admin = User::query()->where('email', 'admin@example.com')->firstOrFail();
        $authUser = app(AuthService::class)->loadAuthenticatedUser($admin->id);

        return [$admin, app(JwtService::class)->issueAccessToken($authUser)];
    }

    public function test_audit_service_redacts_sensitive_fields_recursively_and_queries(): void
    {
        [$admin, $token] = $this->adminToken();

        $id = app(AuditService::class)->record([
            'actorId' => $admin->id,
            'action' => 'SENSITIVE_TEST',
            'resourceType' => 'auth',
            'changes' => [
                'after' => [
                    'password' => 'secret12345',
                    'nested' => ['refreshToken' => 'abc', 'accessToken' => 'xyz', 'safe' => 'ok'],
                ],
            ],
            'metadata' => ['secret' => 'top-secret'],
        ]);

        $show = $this->withToken($token)->getJson("/api/v1/audit-logs/{$id}");
        $show->assertOk()
            ->assertJsonPath('data.changes.after.password', '[REDACTED]')
            ->assertJsonPath('data.changes.after.nested.refreshToken', '[REDACTED]')
            ->assertJsonPath('data.changes.after.nested.accessToken', '[REDACTED]')
            ->assertJsonPath('data.changes.after.nested.safe', 'ok')
            ->assertJsonPath('data.metadata.secret', '[REDACTED]');

        $this->withToken($token)
            ->getJson('/api/v1/audit-logs?from=2026-12-10T00:00:00Z&to=2026-12-01T00:00:00Z')
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');
    }

    public function test_reports_summary_and_range_limits(): void
    {
        [, $token] = $this->adminToken();

        $this->withToken($token)->getJson('/api/v1/reports/summary')
            ->assertOk()
            ->assertJsonPath('data.users.total', 1)
            ->assertJsonPath('data.users.active', 1)
            ->assertJsonStructure(['data' => ['range' => ['from', 'to'], 'users', 'audit' => ['totalEvents', 'byAction', 'byDay']]]);

        config(['contract.report_max_days' => 90]);
        $this->withToken($token)
            ->getJson('/api/v1/reports/summary?from=2026-01-01T00:00:00Z&to=2026-12-31T23:59:59Z')
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR')
            ->assertJsonPath('error.details.0.field', 'to');
    }

    public function test_export_permissions_idor_scoping_sanitization_and_download(): void
    {
        [$admin, $adminToken] = $this->adminToken();
        $activeStatus = Status::query()->where('entity_type', 'user')->where('code', 'active')->firstOrFail();

        // User with reports:read + reports:export but WITHOUT users:read/audit:read fails cross-module check
        $exportOnlyRole = Role::query()->create(['name' => 'exporter', 'display_name' => 'Exporter', 'is_system' => false]);
        $permIds = Permission::query()->whereIn('key', ['reports:read', 'reports:export'])->pluck('id')->all();
        $exportOnlyRole->permissions()->sync($permIds);
        $otherUser = User::query()->create([
            'email' => 'exporter@example.com',
            'password_hash' => Hash::make('ExportPass123!Strong'),
            'first_name' => '=Evil',
            'last_name' => '+Formula<script>alert(1)</script>',
            'status_id' => $activeStatus->id,
            'token_version' => 1,
        ]);
        $otherUser->roles()->sync([$exportOnlyRole->id]);
        $otherToken = app(JwtService::class)->issueAccessToken(app(AuthService::class)->loadAuthenticatedUser($otherUser->id));

        $this->withToken($otherToken)->postJson('/api/v1/reports/exports', [
            'type' => 'users_summary',
            'format' => 'csv',
        ])->assertStatus(403);

        // Queued state check (fake queue keeps status 'pending', download -> 409 CONFLICT)
        Queue::fake();
        $pendingResp = $this->withToken($adminToken)->postJson('/api/v1/reports/exports', [
            'type' => 'users_summary',
            'format' => 'csv',
        ]);
        $pendingResp->assertStatus(202)->assertJsonPath('data.status', 'pending');
        Queue::assertPushed(GenerateReportExportJob::class);

        $pendingId = (string) $pendingResp->json('data.id');
        $this->withToken($adminToken)->getJson("/api/v1/reports/exports/{$pendingId}/download")
            ->assertStatus(409)
            ->assertJsonPath('error.code', 'CONFLICT');

        // IDOR check: otherUser cannot view admin's export
        $this->withToken($otherToken)->getJson("/api/v1/reports/exports/{$pendingId}")
            ->assertStatus(404);

        // Execute job synchronously and verify formula neutralization on CSV download
        (new GenerateReportExportJob($pendingId))->handle(app(ReportService::class));

        $completedShow = $this->withToken($adminToken)->getJson("/api/v1/reports/exports/{$pendingId}");
        $completedShow->assertOk()->assertJsonPath('data.status', 'completed');

        $download = $this->withToken($adminToken)->get("/api/v1/reports/exports/{$pendingId}/download");
        $download->assertOk();
        $contentDisposition = (string) $download->headers->get('Content-Disposition');
        $this->assertStringContainsString('attachment;', $contentDisposition);
        $csvBody = $download->streamedContent();
        $this->assertStringContainsString("'=Evil", $csvBody);
        $this->assertStringContainsString("'+Formula", $csvBody);
        $this->assertDatabaseHas('audit_logs', ['action' => 'REPORT_EXPORT_DOWNLOADED', 'resource_id' => $pendingId]);
    }

    public function test_sync_queue_generates_xlsx_and_pdf_exports(): void
    {
        [, $adminToken] = $this->adminToken();

        $xlsxResp = $this->withToken($adminToken)->postJson('/api/v1/reports/exports', [
            'type' => 'audit_logs',
            'format' => 'xlsx',
        ])->assertStatus(202);
        $xlsxId = (string) $xlsxResp->json('data.id');
        $this->withToken($adminToken)->getJson("/api/v1/reports/exports/{$xlsxId}")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed');

        $pdfResp = $this->withToken($adminToken)->postJson('/api/v1/reports/exports', [
            'type' => 'users_summary',
            'format' => 'pdf',
        ])->assertStatus(202);
        $pdfId = (string) $pdfResp->json('data.id');
        $this->withToken($adminToken)->getJson("/api/v1/reports/exports/{$pdfId}")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed');
        $pdfDownload = $this->withToken($adminToken)->get("/api/v1/reports/exports/{$pdfId}/download");
        $pdfDownload->assertOk();
        $this->assertStringStartsWith('%PDF-', $pdfDownload->streamedContent());
    }
}
