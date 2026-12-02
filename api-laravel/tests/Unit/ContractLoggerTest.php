<?php

namespace Tests\Unit;

use App\Logging\ContractLoggerFactory;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class ContractLoggerTest extends TestCase
{
    public function test_writes_structured_redacted_and_reduced_error_logs_when_not_silent(): void
    {
        $tempDir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'arm-laravel-log-'.uniqid('', true);
        @mkdir($tempDir, 0775, true);

        try {
            $factory = new ContractLoggerFactory;
            $logger = $factory([
                'name' => 'arm-test',
                'path' => $tempDir,
                'level' => 'info',
                'silent' => false,
            ]);

            $logger->info('Health probed', [
                'requestId' => '01900000-0000-7000-8000-000000000001',
                'headers' => [
                    'authorization' => 'Bearer super-secret-jwt',
                    'cookie' => 'refresh_token=secret-cookie',
                ],
                'password' => 'PlainTextPass!',
            ]);
            $logger->error('Boom occurred', [
                'requestId' => '01900000-0000-7000-8000-000000000002',
                'method' => 'GET',
                'url' => '/api/v1/test',
                'exception' => new \RuntimeException('Database exploded'),
            ]);

            foreach ($logger->getHandlers() as $handler) {
                $handler->close();
            }

            $appLog = file_get_contents($tempDir.DIRECTORY_SEPARATOR.'app.log') ?: '';
            $errorLog = file_get_contents($tempDir.DIRECTORY_SEPARATOR.'error.log') ?: '';
            $reducedLog = file_get_contents($tempDir.DIRECTORY_SEPARATOR.'error.reduced.log') ?: '';

            $this->assertStringContainsString('Health probed', $appLog);
            $this->assertStringNotContainsString('super-secret-jwt', $appLog);
            $this->assertStringNotContainsString('secret-cookie', $appLog);
            $this->assertStringNotContainsString('PlainTextPass!', $appLog);
            $this->assertStringContainsString('[REDACTED]', $appLog);
            $this->assertStringContainsString('Boom occurred', $errorLog);
            $this->assertStringNotContainsString('Health probed', $errorLog);

            $reducedLines = array_values(array_filter(explode("\n", trim($reducedLog))));
            $this->assertCount(1, $reducedLines);
            $this->assertMatchesRegularExpression(
                '/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] ERROR req=01900000-0000-7000-8000-000000000002 GET \/api\/v1\/test -> RuntimeException: Database exploded \(tests\/Unit\/ContractLoggerTest\.php:\d+\)$/',
                $reducedLines[0],
            );
        } finally {
            @array_map('unlink', glob($tempDir.DIRECTORY_SEPARATOR.'*') ?: []);
            @rmdir($tempDir);
        }
    }

    public function test_request_logging_middleware_writes_http_requests_to_app_log(): void
    {
        $tempDir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'arm-laravel-reqlog-'.uniqid('', true);
        @mkdir($tempDir, 0775, true);

        try {
            config([
                'logging.default' => 'contract',
                'logging.channels.contract.path' => $tempDir,
                'logging.channels.contract.silent' => false,
                'contract.log_silent' => false,
            ]);
            Log::forgetChannel('contract');

            $this->getJson('/api/v1/health')->assertOk();

            $logger = Log::channel('contract')->getLogger();
            if (method_exists($logger, 'getHandlers')) {
                foreach ($logger->getHandlers() as $handler) {
                    $handler->close();
                }
            }

            $appLog = file_get_contents($tempDir.DIRECTORY_SEPARATOR.'app.log') ?: '';
            $this->assertStringContainsString('GET /api/v1/health -> 200', $appLog);
        } finally {
            Log::forgetChannel('contract');
            @array_map('unlink', glob($tempDir.DIRECTORY_SEPARATOR.'*') ?: []);
            @rmdir($tempDir);
        }
    }
}
