<?php

namespace App\Logging;

use Monolog\Formatter\JsonFormatter;
use Monolog\Handler\NullHandler;
use Monolog\Handler\StreamHandler;
use Monolog\Level;
use Monolog\Logger;
use Monolog\Processor\PsrLogMessageProcessor;

class ContractLoggerFactory
{
    /**
     * Builds the Monolog logger with structured JSON logs (app.log, error.log) and
     * compact single-line diagnostics (error.reduced.log) in STORAGE_LOG_PATH.
     *
     * @param  array<string, mixed>  $config
     */
    public function __invoke(array $config): Logger
    {
        $logger = new Logger((string) ($config['name'] ?? 'contract'));

        $silent = (bool) ($config['silent'] ?? config('contract.log_silent', false));
        if ($silent) {
            $logger->pushHandler(new NullHandler);

            return $logger;
        }

        $basePath = (string) ($config['path'] ?? config('contract.storage_log_path', storage_path('logs')));
        if (! str_starts_with($basePath, '/') && ! preg_match('/^[A-Za-z]:[\\\\\/]/', $basePath)) {
            $basePath = base_path($basePath);
        }
        if (! is_dir($basePath)) {
            @mkdir($basePath, 0775, true);
        }

        $level = Level::fromName((string) ($config['level'] ?? 'info'));

        $jsonFormatter = new JsonFormatter(JsonFormatter::BATCH_MODE_NEWLINES, true);

        $appHandler = new StreamHandler($basePath.DIRECTORY_SEPARATOR.'app.log', $level);
        $appHandler->setFormatter($jsonFormatter);

        $errorHandler = new StreamHandler($basePath.DIRECTORY_SEPARATOR.'error.log', Level::Error);
        $errorHandler->setFormatter($jsonFormatter);

        $reducedHandler = new StreamHandler($basePath.DIRECTORY_SEPARATOR.'error.reduced.log', Level::Error);
        $reducedHandler->setFormatter(new ReducedErrorFormatter);

        $logger->pushProcessor(new PsrLogMessageProcessor);
        $logger->pushProcessor(new RedactSensitiveDataProcessor);
        $logger->pushHandler($appHandler);
        $logger->pushHandler($errorHandler);
        $logger->pushHandler($reducedHandler);

        return $logger;
    }
}
