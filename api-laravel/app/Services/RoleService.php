<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Role;
use App\Support\AuthenticatedUser;
use App\Support\DatabaseHelper;
use App\Support\DateHelper;
use App\Support\ErrorCodes;
use App\Support\SearchHelper;
use App\Support\UuidHelper;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class RoleService
{
    private const SORT_COLUMN_MAP = [
        'createdAt' => 'r.created_at',
        'name' => 'r.name',
        'displayName' => 'r.display_name',
    ];

    public function __construct(
        private readonly AuditService $auditService,
    ) {}

    /**
     * @return list<array{id: string, key: string, module: string, description: ?string}>
     */
    public function listPermissions(): array
    {
        return DB::table('permissions')
            ->select(['id', 'key', 'module', 'description'])
            ->orderBy('module')
            ->orderBy('key')
            ->get()
            ->map(static fn (object $row): array => [
                'id' => (string) $row->id,
                'key' => (string) $row->key,
                'module' => (string) $row->module,
                'description' => $row->description !== null ? (string) $row->description : null,
            ])
            ->all();
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array{items: list<array<string, mixed>>, page: int, limit: int, total: int}
     */
    public function findAll(array $filters): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        $limit = min(100, max(1, (int) ($filters['limit'] ?? 20)));
        $sortBy = self::SORT_COLUMN_MAP[(string) ($filters['sortBy'] ?? 'createdAt')] ?? 'r.created_at';
        $sortOrder = ($filters['sortOrder'] ?? 'desc') === 'asc' ? 'asc' : 'desc';

        $query = DB::table('roles as r')
            ->select(['r.id', 'r.name', 'r.display_name', 'r.description', 'r.is_system', 'r.created_at', 'r.updated_at']);

        if (! empty($filters['search'])) {
            $pattern = SearchHelper::wrapContainsPattern(strtolower(trim((string) $filters['search'])));
            $query->where(function ($sub) use ($pattern): void {
                $sub->whereRaw("LOWER(r.name) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(r.display_name) LIKE ? ESCAPE '!'", [$pattern]);
            });
        }

        $total = (clone $query)->count('r.id');
        $rows = $query
            ->orderBy($sortBy, $sortOrder)
            ->orderBy('r.id', 'asc')
            ->offset(($page - 1) * $limit)
            ->limit($limit)
            ->get();

        $permissionsByRole = $this->loadPermissionsForRoles($rows->pluck('id')->map(fn ($v) => (string) $v)->all());

        return [
            'items' => $rows->map(fn (object $row): array => $this->mapRoleRow($row, $permissionsByRole[(string) $row->id] ?? []))->all(),
            'page' => $page,
            'limit' => $limit,
            'total' => $total,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function findOne(string $id): array
    {
        $uuid = UuidHelper::requireValid($id);
        $row = DB::table('roles as r')
            ->select(['r.id', 'r.name', 'r.display_name', 'r.description', 'r.is_system', 'r.created_at', 'r.updated_at'])
            ->where('r.id', $uuid)
            ->first();

        if ($row === null) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.roleNotFound'),
            );
        }

        $permissionsByRole = $this->loadPermissionsForRoles([(string) $row->id]);

        return $this->mapRoleRow($row, $permissionsByRole[(string) $row->id] ?? []);
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array<string, mixed>
     */
    public function create(array $data, AuthenticatedUser $actor, array $meta): array
    {
        $name = strtolower(trim((string) $data['name']));
        if (DB::table('roles')->where('name', $name)->exists()) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.roleNameAlreadyExists'),
            );
        }

        /** @var list<string> $permissionIds */
        $permissionIds = array_values($data['permissionIds'] ?? []);
        $permissions = $this->resolveAndAuthorizePermissions($permissionIds, $actor);

        $displayName = trim((string) $data['displayName']);
        $description = isset($data['description']) && is_string($data['description'])
            ? trim($data['description'])
            : null;

        $roleId = DatabaseHelper::runWithUniqueConflict(function () use ($name, $displayName, $description, $permissionIds, $permissions, $actor, $meta): string {
            return DB::transaction(function () use ($name, $displayName, $description, $permissionIds, $permissions, $actor, $meta): string {
                $role = Role::query()->create([
                    'name' => $name,
                    'display_name' => $displayName,
                    'description' => $description,
                    'is_system' => false,
                ]);

                if ($permissionIds !== []) {
                    $role->permissions()->sync($permissionIds);
                }

                $this->auditService->record([
                    'actorId' => $actor->id,
                    'action' => 'ROLE_CREATED',
                    'resourceType' => 'role',
                    'resourceId' => $role->id,
                    'changes' => [
                        'after' => [
                            'id' => $role->id,
                            'name' => $name,
                            'displayName' => $displayName,
                            'description' => $description,
                            'permissionKeys' => array_column($permissions, 'key'),
                        ],
                    ],
                    'ipAddress' => $meta['ipAddress'],
                    'userAgent' => $meta['userAgent'],
                    'requestId' => $meta['requestId'],
                ]);

                return $role->id;
            });
        }, 'api.errors.roleNameAlreadyExists');

        return $this->findOne($roleId);
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array<string, mixed>
     */
    public function update(string $id, array $data, AuthenticatedUser $actor, array $meta): array
    {
        $uuid = UuidHelper::requireValid($id);
        $before = $this->findOne($uuid);

        if ($before['name'] === 'super_admin' && ! $actor->hasRole('super_admin')) {
            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.superAdminProtected'),
            );
        }

        $normalizedName = isset($data['name']) ? strtolower(trim((string) $data['name'])) : null;
        if ($before['isSystem'] && $normalizedName !== null && $normalizedName !== $before['name']) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.roleSystemProtected'),
            );
        }

        if ($normalizedName !== null && $normalizedName !== $before['name']) {
            $duplicate = DB::table('roles')->where('name', $normalizedName)->where('id', '!=', $uuid)->exists();
            if ($duplicate) {
                throw new ApiException(
                    errorCode: ErrorCodes::CONFLICT,
                    statusCode: 409,
                    message: __('api.errors.roleNameAlreadyExists'),
                );
            }
        }

        $hasPermissionUpdate = array_key_exists('permissionIds', $data);
        $permissionIds = $hasPermissionUpdate ? array_values($data['permissionIds'] ?? []) : null;
        $nextPermissions = null;

        if ($hasPermissionUpdate && $permissionIds !== null) {
            $nextPermissions = $this->resolveAndAuthorizePermissions($permissionIds, $actor);

            if ($before['name'] === 'super_admin') {
                $nextKeyMap = array_flip(array_column($nextPermissions, 'key'));
                foreach ($before['permissions'] as $existingPerm) {
                    if (! isset($nextKeyMap[$existingPerm['key']])) {
                        throw new ApiException(
                            errorCode: ErrorCodes::CONFLICT,
                            statusCode: 409,
                            message: __('api.errors.superAdminProtected'),
                        );
                    }
                }
            }
        }

        $updatedName = $normalizedName ?? $before['name'];
        $updatedDisplayName = isset($data['displayName']) ? trim((string) $data['displayName']) : $before['displayName'];
        $updatedDescription = array_key_exists('description', $data)
            ? ($data['description'] === null ? null : trim((string) $data['description']))
            : $before['description'];

        DatabaseHelper::runWithUniqueConflict(function () use (
            $uuid,
            $before,
            $updatedName,
            $updatedDisplayName,
            $updatedDescription,
            $hasPermissionUpdate,
            $permissionIds,
            $nextPermissions,
            $actor,
            $meta,
        ): void {
            DB::transaction(function () use (
                $uuid,
                $before,
                $updatedName,
                $updatedDisplayName,
                $updatedDescription,
                $hasPermissionUpdate,
                $permissionIds,
                $nextPermissions,
                $actor,
                $meta,
            ): void {
                DB::table('roles')->where('id', $uuid)->update([
                    'name' => $updatedName,
                    'display_name' => $updatedDisplayName,
                    'description' => $updatedDescription,
                    'updated_at' => CarbonImmutable::now('UTC'),
                ]);

                if ($hasPermissionUpdate && $permissionIds !== null) {
                    /** @var Role $roleModel */
                    $roleModel = Role::query()->findOrFail($uuid);
                    $roleModel->permissions()->sync($permissionIds);
                }

                $this->auditService->record([
                    'actorId' => $actor->id,
                    'action' => 'ROLE_UPDATED',
                    'resourceType' => 'role',
                    'resourceId' => $uuid,
                    'changes' => [
                        'before' => [
                            'name' => $before['name'],
                            'displayName' => $before['displayName'],
                            'description' => $before['description'],
                            'permissionKeys' => array_column($before['permissions'], 'key'),
                        ],
                        'after' => [
                            'name' => $updatedName,
                            'displayName' => $updatedDisplayName,
                            'description' => $updatedDescription,
                            'permissionKeys' => array_column($nextPermissions ?? $before['permissions'], 'key'),
                        ],
                    ],
                    'ipAddress' => $meta['ipAddress'],
                    'userAgent' => $meta['userAgent'],
                    'requestId' => $meta['requestId'],
                ]);
            });
        }, 'api.errors.roleNameAlreadyExists');

        return $this->findOne($uuid);
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     */
    public function remove(string $id, AuthenticatedUser $actor, array $meta): void
    {
        $uuid = UuidHelper::requireValid($id);
        $existing = $this->findOne($uuid);

        if ($existing['isSystem']) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.roleSystemProtected'),
            );
        }

        $activeAssignments = DB::table('user_roles as ur')
            ->join('users as u', 'u.id', '=', 'ur.user_id')
            ->where('ur.role_id', $uuid)
            ->whereNull('u.deleted_at')
            ->count('ur.user_id');

        if ($activeAssignments > 0) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.roleInUse'),
            );
        }

        DB::transaction(function () use ($uuid, $existing, $actor, $meta): void {
            DB::table('roles')->where('id', $uuid)->delete();

            $this->auditService->record([
                'actorId' => $actor->id,
                'action' => 'ROLE_DELETED',
                'resourceType' => 'role',
                'resourceId' => $uuid,
                'changes' => [
                    'before' => [
                        'id' => $existing['id'],
                        'name' => $existing['name'],
                        'displayName' => $existing['displayName'],
                        'permissionKeys' => array_column($existing['permissions'], 'key'),
                    ],
                ],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });
    }

    /**
     * Validates that all roleIds exist (422 otherwise) and that the actor
     * is permitted to assign every role and its permissions (403 otherwise).
     *
     * @param  list<string>  $roleIds
     * @return list<array{id: string, name: string, displayName: string}>
     */
    public function assertAssignableRoles(array $roleIds, AuthenticatedUser $actor): array
    {
        if ($roleIds === []) {
            return [];
        }

        $roles = DB::table('roles')
            ->select(['id', 'name', 'display_name'])
            ->whereIn('id', $roleIds)
            ->get()
            ->map(static fn (object $row): array => [
                'id' => (string) $row->id,
                'name' => (string) $row->name,
                'displayName' => (string) $row->display_name,
            ])
            ->all();

        if (count($roles) !== count($roleIds)) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [[
                    'field' => 'roleIds',
                    'message' => __('api.validation.invalidRoleIds'),
                ]],
            );
        }

        foreach ($roles as $role) {
            if ($role['name'] === 'super_admin' && ! $actor->hasRole('super_admin')) {
                throw new ApiException(
                    errorCode: ErrorCodes::FORBIDDEN,
                    statusCode: 403,
                    message: __('api.errors.privilegeEscalation'),
                );
            }
        }

        $permissionsByRole = $this->loadPermissionsForRoles($roleIds);
        foreach ($roles as $role) {
            foreach ($permissionsByRole[$role['id']] ?? [] as $permission) {
                if (! $actor->hasPermission($permission['key'])) {
                    throw new ApiException(
                        errorCode: ErrorCodes::FORBIDDEN,
                        statusCode: 403,
                        message: __('api.errors.privilegeEscalation'),
                    );
                }
            }
        }

        return $roles;
    }

    /**
     * @param  list<string>  $permissionIds
     * @return list<array{id: string, key: string, module: string, description: ?string}>
     */
    private function resolveAndAuthorizePermissions(array $permissionIds, AuthenticatedUser $actor): array
    {
        if ($permissionIds === []) {
            return [];
        }

        $permissions = DB::table('permissions')
            ->select(['id', 'key', 'module', 'description'])
            ->whereIn('id', $permissionIds)
            ->orderBy('key')
            ->get()
            ->map(static fn (object $row): array => [
                'id' => (string) $row->id,
                'key' => (string) $row->key,
                'module' => (string) $row->module,
                'description' => $row->description !== null ? (string) $row->description : null,
            ])
            ->all();

        if (count($permissions) !== count($permissionIds)) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [[
                    'field' => 'permissionIds',
                    'message' => __('api.validation.invalidPermissionIds'),
                ]],
            );
        }

        foreach ($permissions as $permission) {
            if (! $actor->hasPermission($permission['key'])) {
                throw new ApiException(
                    errorCode: ErrorCodes::FORBIDDEN,
                    statusCode: 403,
                    message: __('api.errors.privilegeEscalation'),
                );
            }
        }

        return $permissions;
    }

    /**
     * @param  list<string>  $roleIds
     * @return array<string, list<array{id: string, key: string, module: string, description: ?string}>>
     */
    private function loadPermissionsForRoles(array $roleIds): array
    {
        if ($roleIds === []) {
            return [];
        }

        $rows = DB::table('role_permissions as rp')
            ->join('permissions as p', 'p.id', '=', 'rp.permission_id')
            ->select(['rp.role_id', 'p.id', 'p.key', 'p.module', 'p.description'])
            ->whereIn('rp.role_id', $roleIds)
            ->orderBy('p.module')
            ->orderBy('p.key')
            ->get();

        $map = [];
        foreach ($rows as $row) {
            $map[(string) $row->role_id][] = [
                'id' => (string) $row->id,
                'key' => (string) $row->key,
                'module' => (string) $row->module,
                'description' => $row->description !== null ? (string) $row->description : null,
            ];
        }

        return $map;
    }

    /**
     * @param  list<array{id: string, key: string, module: string, description: ?string}>  $permissions
     * @return array<string, mixed>
     */
    private function mapRoleRow(object $row, array $permissions): array
    {
        return [
            'id' => (string) $row->id,
            'name' => (string) $row->name,
            'displayName' => (string) $row->display_name,
            'description' => $row->description !== null ? (string) $row->description : null,
            'isSystem' => (bool) $row->is_system,
            'createdAt' => DateHelper::toIsoString($row->created_at),
            'updatedAt' => DateHelper::toIsoString($row->updated_at),
            'permissions' => $permissions,
        ];
    }
}
