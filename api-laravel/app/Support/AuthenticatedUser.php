<?php

namespace App\Support;

final class AuthenticatedUser
{
    /**
     * @param  list<string>  $roles
     * @param  list<string>  $permissions
     */
    public function __construct(
        public readonly string $id,
        public readonly string $email,
        public readonly string $firstName,
        public readonly string $lastName,
        public readonly string $status,
        public readonly int $tokenVersion,
        public readonly ?string $lastLoginAt,
        public readonly array $roles,
        public readonly array $permissions,
        public readonly ?string $avatarUrl = null,
        public readonly ?string $createdAt = null,
    ) {}

    public function hasPermission(string $permission): bool
    {
        return in_array($permission, $this->permissions, true);
    }

    public function hasRole(string $roleName): bool
    {
        return in_array($roleName, $this->roles, true);
    }
}
