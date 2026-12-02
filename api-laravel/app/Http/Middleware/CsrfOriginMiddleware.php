<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Support\ErrorCodes;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Enforces CSRF protection on cookie-authenticated endpoints (/refresh, /logout)
 * by verifying X-Requested-With: fetch and matching Origin/Referer against CORS_ORIGINS.
 */
class CsrfOriginMiddleware
{
    public function handle(Request $request, Closure $next): Response
    {
        $requestedWith = strtolower(trim((string) $request->header('X-Requested-With', '')));
        if ($requestedWith !== 'fetch') {
            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.csrfInvalid'),
            );
        }

        $allowedOrigins = $this->resolveAllowedOrigins();
        $requestOrigin = $request->hasHeader('Origin')
            ? $this->extractOrigin($request->header('Origin'))
            : $this->extractOrigin($request->header('Referer'));

        if ($requestOrigin === null || ! in_array($requestOrigin, $allowedOrigins, true)) {
            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.csrfInvalid'),
            );
        }

        return $next($request);
    }

    /**
     * @return list<string>
     */
    private function resolveAllowedOrigins(): array
    {
        $origins = (array) config('cors.allowed_origins', []);
        $normalized = [];
        foreach ($origins as $origin) {
            $parsed = $this->extractOrigin((string) $origin) ?? trim((string) $origin);
            if ($parsed !== '') {
                $normalized[] = $parsed;
            }
        }

        return array_values(array_unique($normalized));
    }

    private function extractOrigin(?string $rawUrl): ?string
    {
        if (! is_string($rawUrl) || trim($rawUrl) === '') {
            return null;
        }

        $parts = parse_url(trim($rawUrl));
        if (! is_array($parts) || ! isset($parts['scheme'], $parts['host'])) {
            return null;
        }

        $origin = strtolower($parts['scheme']).'://'.strtolower($parts['host']);
        if (isset($parts['port'])) {
            $origin .= ':'.$parts['port'];
        }

        return $origin;
    }
}
