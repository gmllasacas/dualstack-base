<?php

return [
    'app_slug' => env('APP_SLUG', 'arm'),
    'app_port' => (int) env('APP_PORT', 8000),
    'cors_origins' => array_values(array_filter(array_map(
        static fn (string $origin): string => trim($origin),
        explode(',', (string) env('CORS_ORIGINS', 'http://localhost:3000')),
    ))),
    'trust_proxy' => env('TRUST_PROXY', false),
    'swagger_enabled' => filter_var(env('SWAGGER_ENABLED', false), FILTER_VALIDATE_BOOLEAN),
    'health_details' => filter_var(env('HEALTH_DETAILS', false), FILTER_VALIDATE_BOOLEAN),
    'log_silent' => filter_var(env('LOG_SILENT', env('APP_ENV') === 'testing'), FILTER_VALIDATE_BOOLEAN),
    'storage_log_path' => env('STORAGE_LOG_PATH', storage_path('logs')),
    'storage_export_path' => env('STORAGE_EXPORT_PATH', storage_path('app/private/exports')),
    'report_max_rows' => (int) env('REPORT_MAX_ROWS', 50000),
    'report_max_days' => (int) env('REPORT_MAX_DAYS', 90),
    'jwt' => [
        'algorithm' => env('JWT_ALGORITHM', 'HS256'),
        'secret' => env('JWT_SECRET', env('JWT_ACCESS_SECRET', '')),
        'issuer' => env('JWT_ISSUER', 'app-api'),
        'audience' => env('JWT_AUDIENCE', 'app-web'),
        'access_ttl' => (int) env('JWT_ACCESS_TTL', 900),
        'refresh_ttl' => (int) env('JWT_REFRESH_TTL', 604800),
    ],
    'cookie' => [
        'refresh_name' => env('REFRESH_COOKIE_NAME', 'refresh_token'),
        'secure' => filter_var(env('COOKIE_SECURE', false), FILTER_VALIDATE_BOOLEAN),
        'same_site' => env('COOKIE_SAMESITE', env('COOKIE_SAME_SITE', 'lax')),
        'domain' => env('COOKIE_DOMAIN') ?: null,
    ],
    'seed_super_admin' => [
        'email' => env('SEED_SUPER_ADMIN_EMAIL', 'superadmin@example.com'),
        'password' => env('SEED_SUPER_ADMIN_PASSWORD', 'ChangeMe12345!'),
    ],
    'seed_admin' => [
        'email' => env('SEED_ADMIN_EMAIL', 'admin@example.com'),
        'password' => env('SEED_ADMIN_PASSWORD', 'ChangeMe12345!'),
    ],
];
