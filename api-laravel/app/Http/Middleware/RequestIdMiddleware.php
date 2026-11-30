<?php

namespace App\Http\Middleware;

use App\Support\UuidHelper;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/**
 * Validates incoming X-Request-Id as a UUID or generates a fresh UUID v7.
 * Propagates requestId into request attributes, log context, and response headers.
 */
class RequestIdMiddleware
{
    public function handle(Request $request, Closure $next): Response
    {
        $incoming = $request->header('X-Request-Id');
        $requestId = UuidHelper::isValid($incoming)
            ? strtolower(trim((string) $incoming))
            : UuidHelper::generateV7();

        $request->attributes->set('requestId', $requestId);

        Log::withContext([
            'requestId' => $requestId,
            'method' => $request->method(),
            'url' => $request->getRequestUri(),
        ]);

        $response = $next($request);
        $response->headers->set('X-Request-Id', $requestId);

        return $response;
    }
}
