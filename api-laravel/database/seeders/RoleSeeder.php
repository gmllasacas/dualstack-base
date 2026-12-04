<?php

namespace Database\Seeders;

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Seeder;

class RoleSeeder extends Seeder
{
    public function run(): void
    {
        $allPermissionIds = Permission::query()
            ->whereIn('key', array_column(PermissionSeeder::CANONICAL_PERMISSIONS, 'key'))
            ->pluck('id')
            ->all();

        $viewerPermissionIds = Permission::query()
            ->whereIn('key', ['clients:read', 'reports:read'])
            ->pluck('id')
            ->all();

        $superAdmin = Role::query()->updateOrCreate(
            ['name' => 'super_admin'],
            [
                'display_name' => 'Super Admin',
                'description' => 'Full system access',
                'is_system' => true,
            ],
        );
        $superAdmin->permissions()->syncWithoutDetaching($allPermissionIds);

        $admin = Role::query()->updateOrCreate(
            ['name' => 'admin'],
            [
                'display_name' => 'Admin',
                'description' => 'Administrative access without super_admin privileges',
                'is_system' => false,
            ],
        );
        $admin->permissions()->syncWithoutDetaching($allPermissionIds);

        $viewer = Role::query()->updateOrCreate(
            ['name' => 'viewer'],
            [
                'display_name' => 'Viewer',
                'description' => 'Read-only access to clients and reports',
                'is_system' => false,
            ],
        );
        $viewer->permissions()->syncWithoutDetaching($viewerPermissionIds);
    }
}
