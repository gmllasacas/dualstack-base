<?php

namespace App\Providers;

use App\Services\ConfigurationService;
use App\Support\ContractConfigValidator;
use Dedoc\Scramble\Scramble;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // Route registration is gated explicitly via DocsEnabledMiddleware (SWAGGER_ENABLED).
        Scramble::ignoreDefaultRoutes();
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $artisanCommand = $_SERVER['argv'][1] ?? null;
        if (! app()->runningInConsole() || ! in_array($artisanCommand, ['package:discover', 'key:generate', 'config:clear', 'clear-compiled'], true)) {
            ContractConfigValidator::validate();
        }

        RateLimiter::for('api-global', static function (Request $request): Limit {
            return Limit::perMinute(100)->by($request->ip() ?? 'unknown');
        });

        RateLimiter::for('auth-login', static function (Request $request): Limit {
            $limit = max(3, min(100, app(ConfigurationService::class)->getInt('security.login_rate_limit', 10)));

            return Limit::perMinute($limit)->by($request->ip() ?? 'unknown');
        });

        RateLimiter::for('auth-refresh', static function (Request $request): Limit {
            return Limit::perMinute(20)->by($request->ip() ?? 'unknown');
        });

        RateLimiter::for('reports-export', static function (Request $request): Limit {
            $userId = $request->attributes->get('authUser')?->id;

            return Limit::perMinute(10)->by((string) ($userId ?? $request->ip() ?? 'unknown'));
        });
    }
}
