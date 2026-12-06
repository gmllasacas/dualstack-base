<?php

namespace Database\Seeders;

use App\Models\Permission;
use Illuminate\Database\Seeder;

class PermissionSeeder extends Seeder
{
    /**
     * @var array<int, array{key: string, module: string, description: string}>
     */
    public const CANONICAL_PERMISSIONS = [
        ['key' => 'users:read', 'module' => 'users', 'description' => 'List and view users'],
        ['key' => 'users:create', 'module' => 'users', 'description' => 'Create users'],
        ['key' => 'users:update', 'module' => 'users', 'description' => 'Update users and assign user roles'],
        ['key' => 'users:delete', 'module' => 'users', 'description' => 'Soft-delete users'],
        ['key' => 'roles:read', 'module' => 'roles', 'description' => 'List/view roles and list permissions'],
        ['key' => 'roles:create', 'module' => 'roles', 'description' => 'Create roles'],
        ['key' => 'roles:update', 'module' => 'roles', 'description' => 'Update roles and role permissions'],
        ['key' => 'roles:delete', 'module' => 'roles', 'description' => 'Delete non-system roles'],
        ['key' => 'clients:read', 'module' => 'clients', 'description' => 'List and view clients'],
        ['key' => 'clients:create', 'module' => 'clients', 'description' => 'Create clients'],
        ['key' => 'clients:update', 'module' => 'clients', 'description' => 'Update clients'],
        ['key' => 'clients:delete', 'module' => 'clients', 'description' => 'Soft-delete clients'],
        ['key' => 'audit:read', 'module' => 'audit', 'description' => 'List and view audit log entries'],
        ['key' => 'reports:read', 'module' => 'reports', 'description' => 'View report summaries and export statuses'],
        ['key' => 'reports:export', 'module' => 'reports', 'description' => 'Request and download report exports'],
        ['key' => 'configuration:read', 'module' => 'configuration', 'description' => 'View system and branding configuration entries'],
        ['key' => 'configuration:update', 'module' => 'configuration', 'description' => 'Update system and branding configuration entries'],
    ];

    public function run(): void
    {
        foreach (self::CANONICAL_PERMISSIONS as $permission) {
            Permission::query()->updateOrCreate(
                ['key' => $permission['key']],
                [
                    'module' => $permission['module'],
                    'description' => $permission['description'],
                ],
            );
        }
    }
}
