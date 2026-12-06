<?php

namespace Database\Seeders;

use App\Models\Configuration;
use Illuminate\Database\Seeder;

class ConfigurationSeeder extends Seeder
{
    /**
     * @var array<int, array{key: string, value: ?string, value_type: string, group: string, description: string, is_public: bool}>
     */
    public const CANONICAL_CONFIGURATIONS = [
        [
            'key' => 'site.title',
            'value' => 'Project Base',
            'value_type' => 'string',
            'group' => 'branding',
            'description' => 'Application page title shown in browser tabs and header',
            'is_public' => true,
        ],
        [
            'key' => 'site.subtitle',
            'value' => 'Admin Console',
            'value_type' => 'string',
            'group' => 'branding',
            'description' => 'Brand subtitle displayed below the title in the sidebar',
            'is_public' => true,
        ],
        [
            'key' => 'site.icon',
            'value' => '/favicon.ico',
            'value_type' => 'url',
            'group' => 'branding',
            'description' => 'Favicon URL or path for browser tabs',
            'is_public' => true,
        ],
        [
            'key' => 'site.logo',
            'value' => null,
            'value_type' => 'url',
            'group' => 'branding',
            'description' => 'Brand logo URL or path shown in sidebar and login page',
            'is_public' => true,
        ],
        [
            'key' => 'site.login_image',
            'value' => '/login-bg.jpg',
            'value_type' => 'url',
            'group' => 'branding',
            'description' => 'Side image displayed on the login card',
            'is_public' => true,
        ],
        [
            'key' => 'legal.terms_of_service',
            'value' => 'Terms of Service content can be configured in System Configuration.',
            'value_type' => 'string',
            'group' => 'legal',
            'description' => 'Terms of Service text displayed in the login modal',
            'is_public' => true,
        ],
        [
            'key' => 'legal.privacy_policy',
            'value' => 'Privacy Policy content can be configured in System Configuration.',
            'value_type' => 'string',
            'group' => 'legal',
            'description' => 'Privacy Policy text displayed in the login modal',
            'is_public' => true,
        ],
        [
            'key' => 'general.timezone',
            'value' => 'UTC',
            'value_type' => 'string',
            'group' => 'general',
            'description' => 'System IANA timezone used for date inputs, filters, and display formatting',
            'is_public' => true,
        ],
        [
            'key' => 'general.date_format',
            'value' => 'YYYY-MM-DD',
            'value_type' => 'string',
            'group' => 'general',
            'description' => 'Default date format used across tables and forms',
            'is_public' => true,
        ],
        [
            'key' => 'general.default_page_size',
            'value' => '20',
            'value_type' => 'number',
            'group' => 'general',
            'description' => 'Default number of rows per page in data tables (5-100)',
            'is_public' => true,
        ],
        [
            'key' => 'system.maintenance_mode',
            'value' => 'false',
            'value_type' => 'boolean',
            'group' => 'system',
            'description' => 'Enable maintenance mode banner across the application',
            'is_public' => true,
        ],
        [
            'key' => 'system.maintenance_message',
            'value' => 'The system is currently undergoing scheduled maintenance. Please try again later.',
            'value_type' => 'string',
            'group' => 'system',
            'description' => 'Banner message shown when maintenance mode is enabled',
            'is_public' => true,
        ],
        [
            'key' => 'security.password_min_length',
            'value' => '10',
            'value_type' => 'number',
            'group' => 'security',
            'description' => 'Minimum required password length for users (8-72)',
            'is_public' => true,
        ],
        [
            'key' => 'security.login_rate_limit',
            'value' => '10',
            'value_type' => 'number',
            'group' => 'security',
            'description' => 'Maximum login attempts per minute per IP (3-100)',
            'is_public' => false,
        ],
        [
            'key' => 'security.access_token_ttl',
            'value' => '900',
            'value_type' => 'number',
            'group' => 'security',
            'description' => 'JWT access token lifetime in seconds (60-86400)',
            'is_public' => false,
        ],
        [
            'key' => 'security.refresh_token_ttl',
            'value' => '604800',
            'value_type' => 'number',
            'group' => 'security',
            'description' => 'Refresh token lifetime in seconds (300-2592000)',
            'is_public' => false,
        ],
        [
            'key' => 'reports.max_days',
            'value' => '90',
            'value_type' => 'number',
            'group' => 'reports',
            'description' => 'Maximum allowed date range in days for report summaries and exports (1-365)',
            'is_public' => false,
        ],
        [
            'key' => 'reports.max_rows',
            'value' => '50000',
            'value_type' => 'number',
            'group' => 'reports',
            'description' => 'Maximum number of rows exported per report job (100-500000)',
            'is_public' => false,
        ],
    ];

    public function run(): void
    {
        foreach (self::CANONICAL_CONFIGURATIONS as $cfg) {
            Configuration::query()->firstOrCreate(
                ['key' => $cfg['key']],
                [
                    'value' => $cfg['value'],
                    'value_type' => $cfg['value_type'],
                    'group' => $cfg['group'],
                    'description' => $cfg['description'],
                    'is_public' => $cfg['is_public'],
                    'updated_by' => null,
                ],
            );
        }
    }
}
