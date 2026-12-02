<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/**
 * Logs concise HTTP request/response entries to the contract log channel.
 */
class RequestLoggingMiddleware
{
    public function handle(Request $request, Closure $next): Response
    {
        $startedAt = hrtime(true);
        $response = $next($request);
        $durationMs = round((hrtime(true) - $startedAt) / 1_000_000, 1);

        $statusCode = $response->getStatusCode();
        $level = $statusCode >= 400 ? 'warning' : 'info';

        Log::log($level, sprintf('%s %s -> %d (%.1fms)', $request->method(), $request->getRequestUri(), $statusCode, $durationMs), [
            'requestId' => $request->attributes->get('requestId'),
            'method' => $request->method(),
            'url' => $request->getRequestUri(),
            'statusCode' => $statusCode,
            'durationMs' => $durationMs,
            'ip' => $request->ip(),
        ]);

        return $response;
    }
}
