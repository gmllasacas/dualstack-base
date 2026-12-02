<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AuthService;
use App\Services\JwtService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Tests\TestCase;

class CoreInfrastructureTest extends TestCase
{
    use RefreshDatabase;

    public function test_health_minimal_and_detailed_responses(): void
    {
        config(['contract.health_details' => false]);
        $minimal = $this->getJson('/api/v1/health');
        $minimal->assertOk()
            ->assertJsonPath('data.status', 'ok')
            ->assertJsonMissingPath('data.backend')
            ->assertJsonMissingPath('data.database')
            ->assertJsonStructure(['data' => ['status', 'timestamp'], 'meta' => ['requestId']]);

        config(['contract.health_details' => true]);
        $detailed = $this->getJson('/api/v1/health');
        $detailed->assertOk()
            ->assertJsonPath('data.status', 'ok')
            ->assertJsonPath('data.backend', 'laravel')
            ->assertJsonPath('data.database', 'up');
    }

    public function test_request_id_propagation_and_security_headers(): void
    {
        $validId = '01900000-0000-7000-8000-000000000123';
        $response = $this->withHeaders(['X-Request-Id' => strtoupper($validId)])
            ->getJson('/api/v1/health');

        $response->assertOk()
            ->assertHeader('X-Request-Id', $validId)
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertHeaderMissing('X-Powered-By')
            ->assertJsonPath('meta.requestId', $validId);

        $invalidResponse = $this->withHeaders(['X-Request-Id' => 'not-a-uuid'])
            ->getJson('/api/v1/health');
        $generatedId = $invalidResponse->headers->get('X-Request-Id');
        $this->assertNotNull($generatedId);
        $this->assertTrue(Str::isUuid($generatedId));
        $this->assertNotSame('not-a-uuid', $generatedId);
    }

    public function test_cors_allows_configured_origin_and_exposes_contract_headers(): void
    {
        config(['cors.allowed_origins' => ['http://localhost:3000', 'http://localhost:5173']]);

        $allowed = $this->withHeaders(['Origin' => 'http://localhost:3000'])
            ->getJson('/api/v1/health');
        $allowed->assertOk()
            ->assertHeader('Access-Control-Allow-Origin', 'http://localhost:3000')
            ->assertHeader('Access-Control-Allow-Credentials', 'true');
        $exposed = $allowed->headers->get('Access-Control-Expose-Headers', '');
        $this->assertStringContainsString('X-Request-Id', (string) $exposed);
        $this->assertStringContainsString('Content-Disposition', (string) $exposed);

        $disallowed = $this->withHeaders(['Origin' => 'https://evil.example'])
            ->getJson('/api/v1/health');
        $disallowed->assertOk()
            ->assertHeaderMissing('Access-Control-Allow-Origin');
    }

    public function test_statuses_endpoint_requires_auth_validates_and_localizes(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->getJson('/api/v1/statuses')->assertStatus(401);

        $admin = User::query()->where('email', 'admin@example.com')->firstOrFail();
        $authUser = app(AuthService::class)->loadAuthenticatedUser($admin->id);
        $this->assertNotNull($authUser);
        $token = app(JwtService::class)->issueAccessToken($authUser);

        try {
            $filtered = $this->withToken($token)->getJson('/api/v1/statuses?entityType=user');
            $filtered->assertOk()
                ->assertJsonCount(3, 'data')
                ->assertJsonPath('data.0.entityType', 'user')
                ->assertJsonPath('data.0.code', 'active')
                ->assertJsonPath('data.0.label', 'Active')
                ->assertJsonPath('data.0.isDefault', true);

            app()->setLocale('es');
            $spanish = $this->withToken($token)->getJson('/api/v1/statuses?entityType=user');
            $spanish->assertOk()
                ->assertJsonPath('data.0.label', 'Activo')
                ->assertJsonPath('data.1.label', 'Inactivo')
                ->assertJsonPath('data.2.label', 'Suspendido');

            $invalid = $this->withToken($token)->getJson('/api/v1/statuses?entityType=unknown');
            $invalid->assertStatus(422)
                ->assertJsonPath('error.code', 'VALIDATION_ERROR')
                ->assertJsonPath('error.details.0.field', 'entityType')
                ->assertJsonPath('meta.statusCode', 422);
        } finally {
            app()->setLocale('en');
        }
    }

    public function test_error_envelope_for_404_and_unhandled_500_without_leaking_details(): void
    {
        Route::get('/api/v1/_test-error-500', function (): void {
            throw new \RuntimeException('Sensitive SQL secret detail');
        });

        $notFound = $this->getJson('/api/v1/nonexistent-endpoint');
        $notFound->assertStatus(404)
            ->assertJsonPath('error.code', 'NOT_FOUND')
            ->assertJsonPath('meta.statusCode', 404)
            ->assertJsonStructure(['error' => ['code', 'message', 'details'], 'meta' => ['statusCode', 'requestId', 'timestamp']]);

        $internal = $this->getJson('/api/v1/_test-error-500');
        $internal->assertStatus(500)
            ->assertJsonPath('error.code', 'INTERNAL_ERROR')
            ->assertJsonPath('error.message', 'An unexpected error occurred.')
            ->assertJsonPath('error.details', []);
        $this->assertStringNotContainsString('Sensitive SQL secret detail', $internal->getContent() ?: '');
    }

    public function test_openapi_docs_json_respects_swagger_enabled_flag(): void
    {
        config(['contract.swagger_enabled' => false]);
        $disabled = $this->getJson('/api/docs-json');
        $disabled->assertStatus(404);

        config(['contract.swagger_enabled' => true]);
        $enabled = $this->getJson('/api/docs-json');
        $enabled->assertOk()
            ->assertJsonStructure(['openapi', 'paths']);

        $json = $enabled->json();
        $paths = array_keys($json['paths'] ?? []);
        $this->assertContains('/api/v1/health', $paths);
        $this->assertContains('/api/v1/statuses', $paths);
        $this->assertNotEmpty($json['components']['securitySchemes'] ?? []);
    }

    public function test_trust_proxies_config_controls_forwarded_headers(): void
    {
        config(['contract.trust_proxy' => false]);
        $untrusted = $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.5'])
            ->withHeaders(['X-Forwarded-For' => '203.0.113.10', 'X-Forwarded-Proto' => 'https'])
            ->getJson('/api/v1/health');
        $untrusted->assertOk()
            ->assertHeaderMissing('Strict-Transport-Security');

        config(['contract.trust_proxy' => '10.0.0.5']);
        $otherIp = $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.6'])
            ->withHeaders(['X-Forwarded-For' => '203.0.113.10', 'X-Forwarded-Proto' => 'https'])
            ->getJson('/api/v1/health');
        $otherIp->assertOk()
            ->assertHeaderMissing('Strict-Transport-Security');

        $trusted = $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.5'])
            ->withHeaders(['X-Forwarded-For' => '203.0.113.10', 'X-Forwarded-Proto' => 'https'])
            ->getJson('/api/v1/health');
        $trusted->assertOk()
            ->assertHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    public function test_spanish_locale_translates_validation_error_details(): void
    {
        app()->setLocale('en');
        $enResponse = $this->postJson('/api/v1/auth/login', [
            'email' => 'not-an-email',
            'password' => '',
        ]);
        $enResponse->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR')
            ->assertJsonPath('error.message', 'The given data was invalid.');
        $enMessages = array_column($enResponse->json('error.details') ?? [], 'message');
        $this->assertContains('email must be a valid email address', $enMessages);
        $this->assertContains('password must not be empty', $enMessages);

        app()->setLocale('es');
        $esResponse = $this->postJson('/api/v1/auth/login', [
            'email' => 'not-an-email',
            'password' => '',
        ]);
        $esResponse->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_ERROR')
            ->assertJsonPath('error.message', 'Los datos proporcionados no son válidos.');
        $esMessages = array_column($esResponse->json('error.details') ?? [], 'message');
        $this->assertContains('email debe ser un correo electrónico válido', $esMessages);
        $this->assertContains('password no debe estar vacío', $esMessages);
    }
}
