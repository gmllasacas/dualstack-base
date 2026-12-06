<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AuthService;
use App\Services\JwtService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class ConfigurationTest extends TestCase
{
    use RefreshDatabase;

    public function test_configuration_public_read_update_validation_and_branding_upload(): void
    {
        $this->seed(DatabaseSeeder::class);

        $publicRes = $this->getJson('/api/v1/configuration/public');
        $publicRes->assertOk()
            ->assertJsonPath('data.siteTitle', 'Project Base')
            ->assertJsonPath('data.generalTimezone', 'UTC');

        $this->getJson('/api/v1/configuration')->assertStatus(401);

        $admin = User::query()->where('email', 'admin@example.com')->firstOrFail();
        $authUser = app(AuthService::class)->loadAuthenticatedUser($admin->id);
        $this->assertNotNull($authUser);
        $token = app(JwtService::class)->issueAccessToken($authUser);

        $this->withToken($token)
            ->getJson('/api/v1/configuration?group=branding')
            ->assertOk()
            ->assertJsonFragment(['key' => 'site.title']);

        $this->withToken($token)
            ->putJson('/api/v1/configuration', [
                'entries' => [
                    ['key' => 'unknown.key', 'value' => 'test'],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        $this->withToken($token)
            ->putJson('/api/v1/configuration', [
                'entries' => [
                    ['key' => 'site.logo', 'value' => 'javascript:alert(1)'],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        foreach ([
            'https://external.example/logo.png',
            'http://external.example/logo.png',
            '//external.example/logo.png',
            '/configuration/../secret.png',
        ] as $invalidUrl) {
            $this->withToken($token)
                ->putJson('/api/v1/configuration', [
                    'entries' => [
                        ['key' => 'site.logo', 'value' => $invalidUrl],
                    ],
                ])
                ->assertStatus(422)
                ->assertJsonPath('error.code', 'VALIDATION_ERROR');
        }

        $this->withToken($token)
            ->putJson('/api/v1/configuration', [
                'entries' => [
                    ['key' => 'site.icon', 'value' => '/favicon.ico'],
                ],
            ])
            ->assertOk();

        $this->withToken($token)
            ->putJson('/api/v1/configuration', [
                'entries' => [
                    ['key' => 'site.title', 'value' => 'Acme Portal'],
                ],
            ])
            ->assertOk()
            ->assertJsonFragment(['key' => 'site.title', 'value' => 'Acme Portal']);

        $this->getJson('/api/v1/configuration/public')
            ->assertOk()
            ->assertJsonPath('data.siteTitle', 'Acme Portal');

        $this->assertDatabaseHas('audit_logs', [
            'action' => 'CONFIGURATION_UPDATED',
            'resource_type' => 'configuration',
            'actor_id' => $admin->id,
        ]);

        // Minimal 1x1 PNG payload (valid image bytes for GD/mime validation).
        $pngBytes = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            true,
        );
        $this->assertIsString($pngBytes);

        $tmpFile = tempnam(sys_get_temp_dir(), 'logo_');
        $this->assertIsString($tmpFile);
        file_put_contents($tmpFile, $pngBytes);

        $uploadedFile = new UploadedFile($tmpFile, 'logo.png', 'image/png', null, true);
        $uploadRes = $this->withToken($token)->post('/api/v1/configuration/logo', [
            'file' => $uploadedFile,
        ]);
        $uploadRes->assertOk();

        $logoUrl = $this->getJson('/api/v1/configuration/public')->json('data.siteLogo');
        $this->assertIsString($logoUrl);
        $this->assertStringStartsWith('/configuration/assets/', $logoUrl);

        $assetRes = $this->get('/api/v1'.$logoUrl);
        $assetRes->assertOk()
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('Cross-Origin-Resource-Policy', 'cross-origin');

        @unlink(storage_path('app/private/branding/'.basename($logoUrl)));
        @unlink($tmpFile);

        // Verify DB-backed security.password_min_length and security.login_rate_limit enforcement.
        $this->withToken($token)
            ->putJson('/api/v1/configuration', [
                'entries' => [
                    ['key' => 'security.password_min_length', 'value' => '14'],
                    ['key' => 'security.login_rate_limit', 'value' => '3'],
                ],
            ])
            ->assertOk();

        $this->withToken($token)
            ->postJson('/api/v1/users', [
                'email' => 'short-policy@example.com',
                'password' => 'TwelveChar1!',
                'firstName' => 'Short',
                'lastName' => 'Policy',
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        $this->withToken($token)
            ->postJson('/api/v1/users', [
                'email' => 'strong-policy@example.com',
                'password' => 'FourteenChars!',
                'firstName' => 'Strong',
                'lastName' => 'Policy',
            ])
            ->assertStatus(201);

        $this->withToken($token)
            ->patchJson('/api/v1/auth/me/password', [
                'currentPassword' => 'ChangeMe123!Strong',
                'newPassword' => 'TwelveChar1!',
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        for ($i = 0; $i < 3; $i++) {
            $this->postJson('/api/v1/auth/login', [
                'email' => 'missing@example.com',
                'password' => 'WrongPassword1!',
            ])->assertStatus(401);
        }

        $this->postJson('/api/v1/auth/login', [
            'email' => 'missing@example.com',
            'password' => 'WrongPassword1!',
        ])
            ->assertStatus(429)
            ->assertJsonPath('error.code', 'RATE_LIMITED');
    }
}
