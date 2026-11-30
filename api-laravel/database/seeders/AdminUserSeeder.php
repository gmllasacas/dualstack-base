<?php

namespace Database\Seeders;

use App\Models\Role;
use App\Models\Status;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class AdminUserSeeder extends Seeder
{
    public function run(): void
    {
        $email = strtolower(trim((string) config('contract.seed_admin.email', '')));
        $password = (string) config('contract.seed_admin.password', '');

        if ($email === '' || $password === '') {
            throw new \RuntimeException('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be configured before seeding.');
        }

        $activeStatus = Status::query()
            ->where('entity_type', 'user')
            ->where('code', 'active')
            ->firstOrFail();

        $superAdminRole = Role::query()
            ->where('name', 'super_admin')
            ->firstOrFail();

        $passwordHash = Hash::make($password);

        $admin = User::query()
            ->whereNull('deleted_at')
            ->where('email', $email)
            ->first();

        if ($admin !== null) {
            $admin->update([
                'password_hash' => $passwordHash,
                'status_id' => $activeStatus->id,
            ]);
        } else {
            $admin = User::query()->create([
                'email' => $email,
                'password_hash' => $passwordHash,
                'first_name' => 'System',
                'last_name' => 'Admin',
                'status_id' => $activeStatus->id,
                'token_version' => 1,
            ]);
        }

        $admin->roles()->syncWithoutDetaching([$superAdminRole->id]);
    }
}
