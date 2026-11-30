<?php

namespace App\Logging;

use Monolog\Formatter\LineFormatter;
use Monolog\LogRecord;

/**
 * Formats error/critical/emergency Monolog records into compact single-line summaries
 * matching api-nest's error.reduced.log structure:
 * [ISO-UTC] LEVEL req=<uuid> METHOD /path -> ExceptionClass: message (file.php:line)
 */
class ReducedErrorFormatter extends LineFormatter
{
    public function format(LogRecord $record): string
    {
        $timestamp = $record->datetime->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z');
        $level = strtoupper($record->level->getName());
        $context = $record->context;

        $requestId = $context['requestId'] ?? null;
        $reqPart = is_string($requestId) && $requestId !== '' ? " req={$requestId}" : '';

        $method = $context['method'] ?? null;
        $url = $context['url'] ?? null;
        $routePart = is_string($method) && is_string($url) ? " {$method} {$url}" : '';

        $detail = trim($record->message) !== '' ? $record->message : 'Error';
        $exception = $context['exception'] ?? null;

        if ($exception instanceof \Throwable) {
            $className = class_basename($exception);
            $errMessage = trim($exception->getMessage()) !== '' ? $exception->getMessage() : $detail;
            $frame = $this->extractAppFrame($exception);
            $detail = $frame !== null
                ? "{$className}: {$errMessage} ({$frame})"
                : "{$className}: {$errMessage}";
        }

        $detail = preg_replace('/\s+/', ' ', $detail) ?? $detail;

        return "[{$timestamp}] {$level}{$reqPart}{$routePart} -> {$detail}\n";
    }

    private function extractAppFrame(\Throwable $exception): ?string
    {
        $appRoot = str_replace('\\', '/', base_path());
        $frames = array_merge(
            [[
                'file' => $exception->getFile(),
                'line' => $exception->getLine(),
            ]],
            $exception->getTrace(),
        );

        foreach ($frames as $frame) {
            if (! isset($frame['file'], $frame['line'])) {
                continue;
            }
            $file = str_replace('\\', '/', (string) $frame['file']);
            if (! str_contains($file, '/vendor/')) {
                $relative = str_starts_with($file, $appRoot.'/')
                    ? substr($file, strlen($appRoot) + 1)
                    : $file;

                return "{$relative}:{$frame['line']}";
            }
        }

        $fallbackFile = str_replace('\\', '/', $exception->getFile());

        return "{$fallbackFile}:{$exception->getLine()}";
    }
}
