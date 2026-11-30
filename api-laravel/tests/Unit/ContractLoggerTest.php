<?php

namespace Tests\Unit;

use App\Logging\ContractLoggerFactory;
use Tests\TestCase;

class ContractLoggerTest extends TestCase
{
    public function test_writes_structured_and_reduced_error_logs_when_not_silent(): void
    {
        $tempDir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'arm-laravel-log-'.uniqid('', true);
        @mkdir($tempDir, 0775, true);

        $previousSilent = $_ENV['LOG_SILENT'] ?? null;
        putenv('LOG_SILENT=false');
        $_ENV['LOG_SILENT'] = 'false';

        try {
            $factory = new ContractLoggerFactory;
            $logger = $factory([
                'name' => 'arm-test',
                'path' => $tempDir,
                'level' => 'info',
            ]);

            $logger->info('Health probed', ['requestId' => '01900000-0000-7000-8000-000000000001']);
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
            $this->assertStringContainsString('Boom occurred', $errorLog);
            $this->assertStringNotContainsString('Health probed', $errorLog);

            $reducedLines = array_values(array_filter(explode("\n", trim($reducedLog))));
            $this->assertCount(1, $reducedLines);
            $this->assertMatchesRegularExpression(
                '/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] ERROR req=01900000-0000-7000-8000-000000000002 GET \/api\/v1\/test -> RuntimeException: Database exploded \(tests\/Unit\/ContractLoggerTest\.php:\d+\)$/',
                $reducedLines[0],
            );
        } finally {
            if ($previousSilent === null) {
                putenv('LOG_SILENT');
                unset($_ENV['LOG_SILENT']);
            } else {
                putenv("LOG_SILENT={$previousSilent}");
                $_ENV['LOG_SILENT'] = $previousSilent;
            }
            @array_map('unlink', glob($tempDir.DIRECTORY_SEPARATOR.'*') ?: []);
            @rmdir($tempDir);
        }
    }
}
