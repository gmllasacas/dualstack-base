<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Client;
use App\Models\Permission;
use App\Models\RefreshToken;
use App\Models\ReportExport;
use App\Models\Role;
use App\Models\Status;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class SchemaAndSeedTest extends TestCase
{
    use RefreshDatabase;

    public function test_contract_tables_and_columns_match_specification(): void
    {
        $expectedTables = [
            'statuses' => ['id', 'entity_type', 'code', 'label', 'description', 'sort_order', 'is_default', 'created_at', 'updated_at'],
            'users' => ['id', 'email', 'password_hash', 'first_name', 'last_name', 'status_id', 'token_version', 'last_login_at', 'created_at', 'updated_at', 'deleted_at'],
            'refresh_tokens' => ['id', 'user_id', 'token_hash', 'family_id', 'expires_at', 'revoked_at', 'replaced_by_id', 'ip_address', 'user_agent', 'created_at'],
            'roles' => ['id', 'name', 'display_name', 'description', 'is_system', 'created_at', 'updated_at'],
            'permissions' => ['id', 'key', 'module', 'description', 'created_at'],
            'role_permissions' => ['role_id', 'permission_id', 'created_at'],
            'user_roles' => ['user_id', 'role_id', 'created_at'],
            'clients' => ['id', 'name', 'email', 'phone', 'company', 'status_id', 'notes', 'created_by', 'created_at', 'updated_at', 'deleted_at'],
            'audit_logs' => ['id', 'actor_id', 'action', 'resource_type', 'resource_id', 'changes', 'metadata', 'ip_address', 'user_agent', 'request_id', 'created_at'],
            'report_exports' => ['id', 'type', 'format', 'filters', 'status_id', 'file_path', 'file_name', 'error_message', 'requested_by', 'completed_at', 'created_at', 'updated_at'],
        ];

        foreach ($expectedTables as $table => $columns) {
            $this->assertTrue(Schema::hasTable($table), "Missing table {$table}");
            foreach ($columns as $column) {
                $this->assertTrue(Schema::hasColumn($table, $column), "Missing column {$table}.{$column}");
            }
        }
    }

    public function test_database_seeder_is_idempotent_and_uses_uuid_v7(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->seed(DatabaseSeeder::class);

        $this->assertSame(9, Status::query()->count());
        $this->assertSame(15, Permission::query()->count());
        $this->assertSame(3, Role::query()->count());
        $this->assertSame(2, User::query()->count());

        $superAdmin = Role::query()->where('name', 'super_admin')->firstOrFail();
        $this->assertTrue($superAdmin->is_system);
        $this->assertCount(15, $superAdmin->permissions);

        $adminRole = Role::query()->where('name', 'admin')->firstOrFail();
        $this->assertFalse($adminRole->is_system);
        $this->assertCount(15, $adminRole->permissions);

        $viewer = Role::query()->where('name', 'viewer')->firstOrFail();
        $this->assertFalse($viewer->is_system);
        $this->assertSame(['clients:read', 'reports:read'], $viewer->permissions->pluck('key')->sort()->values()->all());

        $superAdminUser = User::query()->where('email', 'superadmin@example.com')->firstOrFail();
        $this->assertSame(1, $superAdminUser->token_version);
        $this->assertTrue(Hash::check('ChangeMe123!Strong', $superAdminUser->password_hash));
        $this->assertSame(['super_admin'], $superAdminUser->roles->pluck('name')->all());
        $this->assertSame('active', $superAdminUser->status->code);

        $admin = User::query()->where('email', 'admin@example.com')->firstOrFail();
        $this->assertSame(1, $admin->token_version);
        $this->assertTrue(Hash::check('ChangeMe123!Strong', $admin->password_hash));
        $this->assertSame(['admin'], $admin->roles->pluck('name')->all());
        $this->assertSame('active', $admin->status->code);

        // Verify UUID v7 format (version nibble '7' at index 14) on all seeded/model records.
        foreach ([$admin->id, $superAdmin->id, $admin->status->id, Permission::query()->firstOrFail()->id] as $uuid) {
            $this->assertMatchesRegularExpression(
                '/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/',
                $uuid,
            );
        }
    }

    public function test_models_support_uuid_v7_and_soft_deletes(): void
    {
        $this->seed(DatabaseSeeder::class);
        $admin = User::query()->firstOrFail();
        $clientActive = Status::query()->where('entity_type', 'client')->where('code', 'active')->firstOrFail();
        $exportPending = Status::query()->where('entity_type', 'report_export')->where('code', 'pending')->firstOrFail();

        $client = Client::query()->create([
            'name' => 'Acme Corp',
            'email' => 'contact@acme.test',
            'status_id' => $clientActive->id,
            'created_by' => $admin->id,
        ]);

        $token = RefreshToken::query()->create([
            'user_id' => $admin->id,
            'token_hash' => hash('sha256', 'sample-token'),
            'family_id' => $client->id,
            'expires_at' => now()->addDays(7),
        ]);

        $audit = AuditLog::query()->create([
            'actor_id' => $admin->id,
            'action' => 'CLIENT_CREATED',
            'resource_type' => 'client',
            'resource_id' => $client->id,
            'changes' => ['after' => ['name' => 'Acme Corp']],
        ]);

        $export = ReportExport::query()->create([
            'type' => 'clients_summary',
            'format' => 'csv',
            'filters' => ['status' => 'active'],
            'status_id' => $exportPending->id,
            'requested_by' => $admin->id,
        ]);

        foreach ([$client->id, $token->id, $audit->id, $export->id] as $uuid) {
            $this->assertMatchesRegularExpression(
                '/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/',
                $uuid,
            );
        }

        $client->delete();
        $this->assertNull(Client::query()->find($client->id));
        $this->assertNotNull(Client::withTrashed()->find($client->id));
    }
}
