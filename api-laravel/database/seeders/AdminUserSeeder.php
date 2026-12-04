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
        $superAdminEmail = strtolower(trim((string) config('contract.seed_super_admin.email', '')));
        $superAdminPassword = (string) config('contract.seed_super_admin.password', '');
        $adminEmail = strtolower(trim((string) config('contract.seed_admin.email', '')));
        $adminPassword = (string) config('contract.seed_admin.password', '');

        if ($superAdminEmail === '' || $superAdminPassword === '') {
            throw new \RuntimeException('SEED_SUPER_ADMIN_EMAIL and SEED_SUPER_ADMIN_PASSWORD must be configured before seeding.');
        }

        if ($adminEmail === '' || $adminPassword === '') {
            throw new \RuntimeException('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be configured before seeding.');
        }

        $activeStatus = Status::query()
            ->where('entity_type', 'user')
            ->where('code', 'active')
            ->firstOrFail();

        $superAdminRole = Role::query()
            ->where('name', 'super_admin')
            ->firstOrFail();

        $adminRole = Role::query()
            ->where('name', 'admin')
            ->firstOrFail();

        $this->upsertSeedUser(
            email: $superAdminEmail,
            passwordHash: Hash::make($superAdminPassword),
            firstName: 'System',
            lastName: 'Super Admin',
            activeStatusId: $activeStatus->id,
            roleId: $superAdminRole->id,
        );

        if ($adminEmail !== $superAdminEmail) {
            $this->upsertSeedUser(
                email: $adminEmail,
                passwordHash: Hash::make($adminPassword),
                firstName: 'Standard',
                lastName: 'Admin',
                activeStatusId: $activeStatus->id,
                roleId: $adminRole->id,
            );
        }
    }

    private function upsertSeedUser(
        string $email,
        string $passwordHash,
        string $firstName,
        string $lastName,
        string $activeStatusId,
        string $roleId,
    ): void {
        $user = User::query()
            ->whereNull('deleted_at')
            ->where('email', $email)
            ->first();

        if ($user !== null) {
            $user->update([
                'password_hash' => $passwordHash,
                'status_id' => $activeStatusId,
            ]);
        } else {
            $user = User::query()->create([
                'email' => $email,
                'password_hash' => $passwordHash,
                'first_name' => $firstName,
                'last_name' => $lastName,
                'status_id' => $activeStatusId,
                'token_version' => 1,
            ]);
        }

        $user->roles()->syncWithoutDetaching([$roleId]);
    }
}
