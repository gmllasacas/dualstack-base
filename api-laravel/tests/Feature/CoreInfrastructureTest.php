<?php

namespace Tests\Feature;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

class CoreInfrastructureTest extends TestCase
{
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
            ->assertHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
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

    public function test_statuses_endpoint_validation_db_query_and_localization(): void
    {
        Schema::dropIfExists('statuses');
        Schema::create('statuses', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('entity_type', 50);
            $table->string('code', 50);
            $table->string('label', 100);
            $table->string('description', 255)->nullable();
            $table->integer('sort_order');
            $table->boolean('is_default')->default(false);
        });

        try {
            \DB::table('statuses')->insert([
                [
                    'id' => '01900000-0000-7000-8000-000000000301',
                    'entity_type' => 'user',
                    'code' => 'active',
                    'label' => 'Active',
                    'description' => null,
                    'sort_order' => 1,
                    'is_default' => true,
                ],
                [
                    'id' => '01900000-0000-7000-8000-000000000302',
                    'entity_type' => 'user',
                    'code' => 'suspended',
                    'label' => 'Suspended',
                    'description' => null,
                    'sort_order' => 3,
                    'is_default' => false,
                ],
                [
                    'id' => '01900000-0000-7000-8000-000000000101',
                    'entity_type' => 'client',
                    'code' => 'active',
                    'label' => 'Active',
                    'description' => null,
                    'sort_order' => 1,
                    'is_default' => true,
                ],
            ]);

            $filtered = $this->getJson('/api/v1/statuses?entityType=user');
            $filtered->assertOk()
                ->assertJsonCount(2, 'data')
                ->assertJsonPath('data.0.entityType', 'user')
                ->assertJsonPath('data.0.code', 'active')
                ->assertJsonPath('data.0.label', 'Active')
                ->assertJsonPath('data.0.isDefault', true);

            app()->setLocale('es');
            $spanish = $this->getJson('/api/v1/statuses?entityType=user');
            $spanish->assertOk()
                ->assertJsonPath('data.0.label', 'Activo')
                ->assertJsonPath('data.1.label', 'Suspendido');

            $invalid = $this->getJson('/api/v1/statuses?entityType=unknown');
            $invalid->assertStatus(422)
                ->assertJsonPath('error.code', 'VALIDATION_ERROR')
                ->assertJsonPath('error.details.0.field', 'entityType')
                ->assertJsonPath('meta.statusCode', 422);
        } finally {
            app()->setLocale('en');
            Schema::dropIfExists('statuses');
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
    }

    public function test_trust_proxies_config_controls_forwarded_headers(): void
    {
        config(['contract.trust_proxy' => false]);
        $untrusted = $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.5'])
            ->withHeaders(['X-Forwarded-For' => '203.0.113.10', 'X-Forwarded-Proto' => 'https'])
            ->getJson('/api/v1/health');
        $untrusted->assertOk()
            ->assertHeaderMissing('Strict-Transport-Security');

        config(['contract.trust_proxy' => '*']);
        $trusted = $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.5'])
            ->withHeaders(['X-Forwarded-For' => '203.0.113.10', 'X-Forwarded-Proto' => 'https'])
            ->getJson('/api/v1/health');
        $trusted->assertOk()
            ->assertHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
}
