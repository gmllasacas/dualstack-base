<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Permission;
use App\Models\RefreshToken;
use App\Models\Role;
use App\Models\User;
use App\Services\AuthService;
use App\Services\JwtService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class UsersAndClientsTest extends TestCase
{
    use RefreshDatabase;

    private function adminToken(): array
    {
        $this->seed(DatabaseSeeder::class);
        $admin = User::query()->where('email', 'admin@example.com')->firstOrFail();
        $authUser = app(AuthService::class)->loadAuthenticatedUser($admin->id);

        return [$admin, app(JwtService::class)->issueAccessToken($authUser)];
    }

    public function test_users_crud_self_locks_escalation_revocation_and_soft_delete(): void
    {
        [$admin, $token] = $this->adminToken();
        $viewerRole = Role::query()->where('name', 'viewer')->firstOrFail();
        $superAdminRole = Role::query()->where('name', 'super_admin')->firstOrFail();

        // Create user
        $created = $this->withToken($token)->postJson('/api/v1/users', [
            'email' => 'jane.doe@example.com',
            'password' => 'StrongPassword!123',
            'firstName' => 'Jane',
            'lastName' => 'Doe',
            'roleIds' => [$viewerRole->id],
        ]);
        $created->assertStatus(201)
            ->assertJsonPath('data.email', 'jane.doe@example.com')
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.roles.0.name', 'viewer');
        $janeId = (string) $created->json('data.id');

        // Invalid UUID param returns 400 BAD_REQUEST
        $this->withToken($token)->getJson('/api/v1/users/not-a-uuid')
            ->assertStatus(400)
            ->assertJsonPath('error.code', 'BAD_REQUEST');

        // Duplicate email returns 409
        $this->withToken($token)->postJson('/api/v1/users', [
            'email' => 'JANE.DOE@example.com',
            'password' => 'StrongPassword!123',
            'firstName' => 'Jane',
            'lastName' => 'Dup',
        ])->assertStatus(409);

        // Self-locks rejected with 409 CONFLICT
        $this->withToken($token)->patchJson("/api/v1/users/{$admin->id}", ['status' => 'inactive'])->assertStatus(409);
        $this->withToken($token)->putJson("/api/v1/users/{$admin->id}/roles", ['roleIds' => [$viewerRole->id]])->assertStatus(409);
        $this->withToken($token)->deleteJson("/api/v1/users/{$admin->id}")->assertStatus(409);

        // Non-super_admin user operator with users:create cannot assign super_admin
        $userCreatorRole = Role::query()->create(['name' => 'user_creator', 'display_name' => 'User Creator', 'is_system' => false]);
        $userCreatorRole->permissions()->sync(Permission::query()->where('module', 'users')->pluck('id')->all());
        $opToken = app(JwtService::class)->issueAccessToken(app(AuthService::class)->loadAuthenticatedUser($janeId));
        User::query()->findOrFail($janeId)->roles()->sync([$userCreatorRole->id]);
        $opToken = app(JwtService::class)->issueAccessToken(app(AuthService::class)->loadAuthenticatedUser($janeId));

        $this->withToken($opToken)->postJson('/api/v1/users', [
            'email' => 'escalate@example.com',
            'password' => 'StrongPassword!123',
            'firstName' => 'Bad',
            'lastName' => 'Actor',
            'roleIds' => [$superAdminRole->id],
        ])->assertStatus(403);

        // Login Jane to issue refresh token, then suspend Jane -> revokes refresh tokens & bumps token_version
        $janeLogin = $this->postJson('/api/v1/auth/login', [
            'email' => 'jane.doe@example.com',
            'password' => 'StrongPassword!123',
        ])->assertOk();
        $janeAccess = (string) $janeLogin->json('data.accessToken');

        $this->withToken($token)->patchJson("/api/v1/users/{$janeId}", ['status' => 'suspended'])
            ->assertOk()
            ->assertJsonPath('data.status', 'suspended');

        $this->assertSame(0, RefreshToken::query()->where('user_id', $janeId)->whereNull('revoked_at')->count());
        $this->withToken($janeAccess)->getJson('/api/v1/auth/me')->assertStatus(401);

        // Invalid status returns 422 VALIDATION_ERROR
        $this->withToken($token)->patchJson("/api/v1/users/{$janeId}", ['status' => 'nonexistent'])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        // Soft-delete hides user from both list and show, and liberates email with .delete.<epoch_ms>
        $this->withToken($token)->deleteJson("/api/v1/users/{$janeId}")->assertOk();
        $this->withToken($token)->getJson("/api/v1/users/{$janeId}")->assertStatus(404);
        $this->withToken($token)->getJson('/api/v1/users?search='.urlencode('jane.doe@example.com'))
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $deletedUser = User::withTrashed()->findOrFail($janeId);
        $this->assertMatchesRegularExpression('/^jane\.doe@example\.com\.delete\.\d+$/', $deletedUser->email);

        $recreated = $this->withToken($token)->postJson('/api/v1/users', [
            'email' => 'jane.doe@example.com',
            'password' => 'StrongPassword!123',
            'firstName' => 'Jane',
            'lastName' => 'Recreated',
        ]);
        $recreated->assertStatus(201);

        // Original email preserved in USER_DELETED audit log
        $this->assertDatabaseHas('audit_logs', ['action' => 'USER_DELETED', 'resource_id' => $janeId]);
    }

    public function test_clients_crud_wildcard_search_and_soft_delete_email_liberation(): void
    {
        [, $token] = $this->adminToken();

        $created = $this->withToken($token)->postJson('/api/v1/clients', [
            'name' => '100% Corp',
            'email' => 'contact@acme.example',
            'phone' => '+1-555-0100',
            'company' => 'Acme_Holdings',
        ]);
        $created->assertStatus(201)
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.createdBy.email', 'admin@example.com');
        $clientId = (string) $created->json('data.id');

        $this->withToken($token)->postJson('/api/v1/clients', [
            'name' => 'Other Corp',
            'email' => 'other@example.com',
        ])->assertStatus(201);

        // Literal `%` wildcard search must match only '100% Corp', not 'Other Corp'
        $search = $this->withToken($token)->getJson('/api/v1/clients?search='.urlencode('100%'));
        $search->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $clientId);

        // Duplicate email returns 409; invalid status returns 422
        $this->withToken($token)->postJson('/api/v1/clients', [
            'name' => 'Dup',
            'email' => 'contact@acme.example',
        ])->assertStatus(409);
        $this->withToken($token)->postJson('/api/v1/clients', [
            'name' => 'BadStatus',
            'email' => 'badstatus@example.com',
            'status' => 'suspended',
        ])->assertStatus(422);

        $this->withToken($token)->patchJson("/api/v1/clients/{$clientId}", [
            'status' => 'inactive',
            'notes' => 'Paused',
        ])->assertOk()->assertJsonPath('data.status', 'inactive');

        // Soft-delete hides record from list & show and liberates email
        $this->withToken($token)->deleteJson("/api/v1/clients/{$clientId}")->assertOk();
        $this->withToken($token)->getJson("/api/v1/clients/{$clientId}")->assertStatus(404);
        $this->withToken($token)->getJson('/api/v1/clients?search='.urlencode('contact@acme.example'))
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $deletedClient = Client::withTrashed()->findOrFail($clientId);
        $this->assertMatchesRegularExpression('/^contact@acme\.example\.delete\.\d+$/', $deletedClient->email);

        $this->withToken($token)->postJson('/api/v1/clients', [
            'name' => 'Acme Reborn',
            'email' => 'contact@acme.example',
        ])->assertStatus(201);
    }
}
