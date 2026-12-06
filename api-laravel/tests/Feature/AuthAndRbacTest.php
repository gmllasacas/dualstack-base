<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Permission;
use App\Models\RefreshToken;
use App\Models\Role;
use App\Models\Status;
use App\Models\User;
use App\Services\AuthService;
use App\Services\JwtService;
use Database\Seeders\DatabaseSeeder;
use Firebase\JWT\JWT;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AuthAndRbacTest extends TestCase
{
    use RefreshDatabase;

    private function adminLoginResponse()
    {
        return $this->postJson('/api/v1/auth/login', [
            'email' => 'admin@example.com',
            'password' => 'ChangeMe123!Strong',
        ]);
    }

    public function test_login_sets_http_only_cookie_and_logs_failures(): void
    {
        $this->seed(DatabaseSeeder::class);

        // Missing user triggers constant-time check + 401
        $this->postJson('/api/v1/auth/login', [
            'email' => 'missing@example.com',
            'password' => 'ChangeMe123!Strong',
        ])->assertStatus(401)->assertJsonPath('error.code', 'UNAUTHORIZED');

        // Wrong password triggers 401
        $this->postJson('/api/v1/auth/login', [
            'email' => 'admin@example.com',
            'password' => 'WrongPassword123!',
        ])->assertStatus(401)->assertJsonPath('error.code', 'UNAUTHORIZED');

        // Inactive user triggers 403 accountInactive
        $inactiveStatus = Status::query()->where('entity_type', 'user')->where('code', 'inactive')->firstOrFail();
        $inactiveUser = User::query()->create([
            'email' => 'inactive@example.com',
            'password_hash' => Hash::make('ChangeMe123!Strong'),
            'first_name' => 'Inactive',
            'last_name' => 'User',
            'status_id' => $inactiveStatus->id,
            'token_version' => 1,
        ]);

        $this->postJson('/api/v1/auth/login', [
            'email' => $inactiveUser->email,
            'password' => 'ChangeMe123!Strong',
        ])->assertStatus(403)->assertJsonPath('error.code', 'FORBIDDEN');

        // Successful login
        $response = $this->adminLoginResponse();
        $response->assertOk()
            ->assertJsonPath('data.tokenType', 'Bearer')
            ->assertJsonPath('data.expiresIn', 900)
            ->assertJsonPath('data.user.email', 'admin@example.com')
            ->assertJsonPath('data.user.status', 'active')
            ->assertCookie('refresh_token');

        $cookie = $response->getCookie('refresh_token', decrypt: false);
        $this->assertNotNull($cookie);
        $this->assertTrue($cookie->isHttpOnly());
        $this->assertSame('/api/v1/auth', $cookie->getPath());

        $this->assertDatabaseHas('audit_logs', ['action' => 'AUTH_LOGIN_SUCCESS']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'AUTH_LOGIN_FAILED']);
    }

    public function test_login_supports_node_2b_bcrypt_hashes(): void
    {
        $this->seed(DatabaseSeeder::class);
        $activeStatus = Status::query()->where('entity_type', 'user')->where('code', 'active')->firstOrFail();

        $phpHash = Hash::make('ChangeMe123!Strong');
        $nodeStyleHash = '$2b$'.substr($phpHash, 4);

        User::query()->create([
            'email' => 'node.seeded@example.com',
            'password_hash' => $nodeStyleHash,
            'first_name' => 'Node',
            'last_name' => 'Seeded',
            'status_id' => $activeStatus->id,
            'token_version' => 1,
        ]);

        $login = $this->postJson('/api/v1/auth/login', [
            'email' => 'node.seeded@example.com',
            'password' => 'ChangeMe123!Strong',
        ]);
        $login->assertOk()
            ->assertJsonPath('data.user.email', 'node.seeded@example.com');

        $token = (string) $login->json('data.accessToken');
        $this->withToken($token)
            ->patchJson('/api/v1/auth/me/password', [
                'currentPassword' => 'ChangeMe123!Strong',
                'newPassword' => 'UpdatedPass123!Strong',
            ])
            ->assertOk()
            ->assertJsonPath('data.success', true);
    }

    public function test_jwt_hs256_pinning_expired_token_and_token_version_revocation(): void
    {
        $this->seed(DatabaseSeeder::class);
        $admin = User::query()->where('email', 'admin@example.com')->firstOrFail();
        $authUser = app(AuthService::class)->loadAuthenticatedUser($admin->id);
        $this->assertNotNull($authUser);

        $jwtService = app(JwtService::class);
        $expired = $jwtService->issueAccessToken($authUser, -10);
        $this->withToken($expired)
            ->getJson('/api/v1/auth/me')
            ->assertStatus(401)
            ->assertJsonPath('error.code', 'TOKEN_EXPIRED');

        // Unpinned / wrong-alg unsigned JWT rejected
        $header = rtrim(strtr(base64_encode('{"alg":"none","typ":"JWT"}'), '+/', '-_'), '=');
        $payload = rtrim(strtr(base64_encode(json_encode([
            'sub' => $admin->id,
            'email' => $admin->email,
            'jti' => $admin->id,
            'tv' => 1,
            'iss' => 'app-api',
            'aud' => 'app-web',
            'iat' => time(),
            'exp' => time() + 600,
        ]) ?: ''), '+/', '-_'), '=');
        $this->withToken("{$header}.{$payload}.")
            ->getJson('/api/v1/auth/me')
            ->assertStatus(401)
            ->assertJsonPath('error.code', 'UNAUTHORIZED');

        // Wrong issuer rejected
        $wrongIssuer = JWT::encode([
            'sub' => $admin->id,
            'email' => $admin->email,
            'jti' => $admin->id,
            'tv' => 1,
            'iss' => 'other-issuer',
            'aud' => 'app-web',
            'iat' => time(),
            'exp' => time() + 600,
        ], (string) config('contract.jwt.secret'), 'HS256');
        $this->withToken($wrongIssuer)
            ->getJson('/api/v1/auth/me')
            ->assertStatus(401)
            ->assertJsonPath('error.code', 'UNAUTHORIZED');

        // Valid token invalidated immediately upon logout (token_version increment)
        $login = $this->adminLoginResponse()->assertOk();
        $accessToken = (string) $login->json('data.accessToken');
        $refreshCookie = $login->getCookie('refresh_token', decrypt: false);

        $this->withToken($accessToken)->getJson('/api/v1/auth/me')->assertOk()
            ->assertJsonPath('data.email', 'admin@example.com');

        // Logout enforces CsrfOriginMiddleware before revoking token
        $this->withToken($accessToken)
            ->postJson('/api/v1/auth/logout')
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'FORBIDDEN');

        $this->withToken($accessToken)
            ->withHeaders([
                'X-Requested-With' => 'fetch',
                'Origin' => 'https://evil.example',
            ])
            ->postJson('/api/v1/auth/logout')
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'FORBIDDEN');

        $this->withToken($accessToken)
            ->withCredentials()
            ->withUnencryptedCookie('refresh_token', (string) $refreshCookie?->getValue())
            ->withHeaders([
                'X-Requested-With' => 'fetch',
                'Origin' => 'http://localhost:3000',
            ])
            ->postJson('/api/v1/auth/logout')
            ->assertOk()
            ->assertJsonPath('data.success', true);

        $this->withToken($accessToken)
            ->getJson('/api/v1/auth/me')
            ->assertStatus(401)
            ->assertJsonPath('error.code', 'UNAUTHORIZED');
    }

    public function test_csrf_guard_rotation_and_refresh_reuse_revocation(): void
    {
        $this->seed(DatabaseSeeder::class);
        $login = $this->adminLoginResponse()->assertOk();
        $rawToken1 = (string) $login->getCookie('refresh_token', decrypt: false)?->getValue();

        // Missing X-Requested-With or invalid Origin fails CSRF
        $this->withCredentials()
            ->withUnencryptedCookie('refresh_token', $rawToken1)
            ->postJson('/api/v1/auth/refresh')
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'FORBIDDEN');

        $this->withCredentials()
            ->withUnencryptedCookie('refresh_token', $rawToken1)
            ->withHeaders(['X-Requested-With' => 'fetch', 'Origin' => 'https://evil.example'])
            ->postJson('/api/v1/auth/refresh')
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'FORBIDDEN');

        // Valid rotation succeeds
        $rotated = $this->withCredentials()
            ->withUnencryptedCookie('refresh_token', $rawToken1)
            ->withHeaders(['X-Requested-With' => 'fetch', 'Origin' => 'http://localhost:3000'])
            ->postJson('/api/v1/auth/refresh');
        $rotated->assertOk()
            ->assertJsonStructure(['data' => ['accessToken', 'tokenType', 'expiresIn']]);

        $rawToken2 = (string) $rotated->getCookie('refresh_token', decrypt: false)?->getValue();
        $this->assertNotSame($rawToken1, $rawToken2);

        // Reuse of rawToken1 revokes whole family (including rawToken2) & logs AUTH_TOKEN_REUSE_DETECTED
        $this->withCredentials()
            ->withUnencryptedCookie('refresh_token', $rawToken1)
            ->withHeaders(['X-Requested-With' => 'fetch', 'Origin' => 'http://localhost:3000'])
            ->postJson('/api/v1/auth/refresh')
            ->assertStatus(401);

        $this->assertSame(0, RefreshToken::query()->whereNull('revoked_at')->count());
        $this->assertDatabaseHas('audit_logs', ['action' => 'AUTH_TOKEN_REUSE_DETECTED']);
    }

    public function test_change_password_policy_and_session_invalidation(): void
    {
        $this->seed(DatabaseSeeder::class);
        $login = $this->adminLoginResponse()->assertOk();
        $accessToken = (string) $login->json('data.accessToken');

        // Exceeds 72 UTF-8 bytes
        $this->withToken($accessToken)
            ->patchJson('/api/v1/auth/me/password', [
                'currentPassword' => 'ChangeMe123!Strong',
                'newPassword' => str_repeat('a', 73),
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        // Wrong current password
        $this->withToken($accessToken)
            ->patchJson('/api/v1/auth/me/password', [
                'currentPassword' => 'IncorrectPass123!',
                'newPassword' => 'NewStrongPassword!99',
            ])
            ->assertStatus(401);

        // Valid change revokes sessions & increments token_version
        $this->withToken($accessToken)
            ->patchJson('/api/v1/auth/me/password', [
                'currentPassword' => 'ChangeMe123!Strong',
                'newPassword' => 'NewStrongPassword!99',
            ])
            ->assertOk()
            ->assertJsonPath('data.success', true);

        $this->withToken($accessToken)->getJson('/api/v1/auth/me')->assertStatus(401);
        $this->assertSame(0, RefreshToken::query()->whereNull('revoked_at')->count());
        $this->assertNotNull(AuditLog::query()->where('action', 'AUTH_PASSWORD_CHANGED')->first());
    }

    public function test_rbac_roles_and_escalation_guards(): void
    {
        $this->seed(DatabaseSeeder::class);
        $login = $this->adminLoginResponse()->assertOk();
        $adminToken = (string) $login->json('data.accessToken');

        // Viewer lacks roles:create & roles:read
        $viewerRole = Role::query()->where('name', 'viewer')->firstOrFail();
        $activeStatus = Status::query()->where('entity_type', 'user')->where('code', 'active')->firstOrFail();
        $viewerUser = User::query()->create([
            'email' => 'viewer@example.com',
            'password_hash' => Hash::make('ViewerPass123!Strong'),
            'first_name' => 'View',
            'last_name' => 'Only',
            'status_id' => $activeStatus->id,
            'token_version' => 1,
        ]);
        $viewerUser->roles()->sync([$viewerRole->id]);
        $viewerAuth = app(AuthService::class)->loadAuthenticatedUser($viewerUser->id);
        $viewerToken = app(JwtService::class)->issueAccessToken($viewerAuth);

        $this->withToken($viewerToken)->getJson('/api/v1/roles')->assertStatus(403);

        // Role manager with roles:create/read/update but NOT users:delete cannot escalate
        $rolesPerms = Permission::query()->where('module', 'roles')->pluck('id')->all();
        $usersDeletePerm = Permission::query()->where('key', 'users:delete')->firstOrFail();
        $roleManagerRole = Role::query()->create([
            'name' => 'role_manager',
            'display_name' => 'Role Manager',
            'is_system' => false,
        ]);
        $roleManagerRole->permissions()->sync($rolesPerms);
        $roleManager = User::query()->create([
            'email' => 'role.mgr@example.com',
            'password_hash' => Hash::make('ManagerPass123!Strong'),
            'first_name' => 'Role',
            'last_name' => 'Mgr',
            'status_id' => $activeStatus->id,
            'token_version' => 1,
        ]);
        $roleManager->roles()->sync([$roleManagerRole->id]);
        $mgrToken = app(JwtService::class)->issueAccessToken(app(AuthService::class)->loadAuthenticatedUser($roleManager->id));

        // Cannot create role containing permission actor doesn't hold
        $this->withToken($mgrToken)
            ->postJson('/api/v1/roles', [
                'name' => 'escalated',
                'displayName' => 'Escalated',
                'permissionIds' => [$usersDeletePerm->id],
            ])
            ->assertStatus(403);

        // Admin creates custom role, updates it, blocks system delete and in-use delete, then deletes unused
        $clientsReadPerm = Permission::query()->where('key', 'clients:read')->firstOrFail();
        $created = $this->withToken($adminToken)
            ->postJson('/api/v1/roles', [
                'name' => 'support_agent',
                'displayName' => 'Support Agent',
                'permissionIds' => [$clientsReadPerm->id],
            ]);
        $created->assertStatus(201)->assertJsonPath('data.name', 'support_agent');
        $customRoleId = (string) $created->json('data.id');

        $superAdmin = Role::query()->where('name', 'super_admin')->firstOrFail();
        $this->withToken($adminToken)->deleteJson("/api/v1/roles/{$superAdmin->id}")->assertStatus(409);
        $this->withToken($adminToken)->deleteJson("/api/v1/roles/{$viewerRole->id}")->assertStatus(409);

        $this->withToken($adminToken)
            ->patchJson("/api/v1/roles/{$customRoleId}", ['displayName' => 'Support Tier 1'])
            ->assertOk()
            ->assertJsonPath('data.displayName', 'Support Tier 1');

        $this->withToken($adminToken)
            ->deleteJson("/api/v1/roles/{$customRoleId}")
            ->assertOk()
            ->assertJsonPath('data.success', true);
    }

    public function test_change_email_rejects_duplicate_with_conflict(): void
    {
        $this->seed(DatabaseSeeder::class);
        $login = $this->adminLoginResponse()->assertOk();
        $accessToken = (string) $login->json('data.accessToken');

        $this->withToken($accessToken)
            ->patchJson('/api/v1/auth/me/email', [
                'email' => 'superadmin@example.com',
                'currentPassword' => 'ChangeMe123!Strong',
            ])
            ->assertStatus(409)
            ->assertJsonPath('error.code', 'CONFLICT');

        $this->withToken($accessToken)
            ->patchJson('/api/v1/auth/me/email', [
                'email' => 'renamed.admin@example.com',
                'currentPassword' => 'ChangeMe123!Strong',
            ])
            ->assertOk()
            ->assertJsonPath('data.email', 'renamed.admin@example.com');
    }
}
