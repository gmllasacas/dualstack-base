<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Gates OpenAPI/Swagger routes behind SWAGGER_ENABLED=true so docs endpoints return 404 when disabled.
 */
class DocsEnabledMiddleware
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! (bool) config('contract.swagger_enabled', false)) {
            abort(404);
        }

        return $next($request);
    }
}
