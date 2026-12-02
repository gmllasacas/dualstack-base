<?php

use App\Exceptions\ExceptionRenderer;
use App\Http\Middleware\CsrfOriginMiddleware;
use App\Http\Middleware\JwtAuthMiddleware;
use App\Http\Middleware\RequestIdMiddleware;
use App\Http\Middleware\RequestLoggingMiddleware;
use App\Http\Middleware\RequirePermissionMiddleware;
use App\Http\Middleware\SecurityHeadersMiddleware;
use App\Http\Middleware\TrustProxies as AppTrustProxies;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        apiPrefix: 'api/v1',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->replace(TrustProxies::class, AppTrustProxies::class);
        $middleware->prepend(RequestLoggingMiddleware::class);
        $middleware->prepend(RequestIdMiddleware::class);
        $middleware->append(SecurityHeadersMiddleware::class);
        $middleware->alias([
            'jwt.auth' => JwtAuthMiddleware::class,
            'permission' => RequirePermissionMiddleware::class,
            'csrf.origin' => CsrfOriginMiddleware::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request): bool => $request->is('api/*') || $request->expectsJson(),
        );

        $exceptions->render(
            fn (Throwable $exception, Request $request) => ExceptionRenderer::render($exception, $request),
        );
    })->create();
