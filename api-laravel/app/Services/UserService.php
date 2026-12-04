<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Support\AuthenticatedUser;
use App\Support\DatabaseHelper;
use App\Support\DateHelper;
use App\Support\ErrorCodes;
use App\Support\RequestContext;
use App\Support\SearchHelper;
use App\Support\UuidHelper;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class UserService
{
    private const SORT_COLUMN_MAP = [
        'createdAt' => 'u.created_at',
        'email' => 'u.email',
        'firstName' => 'u.first_name',
        'status' => 's.code',
    ];

    public function __construct(
        private readonly StatusesService $statusesService,
        private readonly RoleService $roleService,
        private readonly RefreshTokenService $refreshTokenService,
        private readonly AuditService $auditService,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array{items: list<array<string, mixed>>, page: int, limit: int, total: int}
     */
    public function findAll(array $filters): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        $limit = min(100, max(1, (int) ($filters['limit'] ?? 20)));
        $sortBy = self::SORT_COLUMN_MAP[(string) ($filters['sortBy'] ?? 'createdAt')] ?? 'u.created_at';
        $sortOrder = ($filters['sortOrder'] ?? 'desc') === 'asc' ? 'asc' : 'desc';

        $query = DB::table('users as u')
            ->join('statuses as s', 's.id', '=', 'u.status_id')
            ->select([
                'u.id',
                'u.email',
                'u.first_name',
                'u.last_name',
                's.code as status',
                'u.last_login_at',
                'u.created_at',
                'u.updated_at',
            ])
            ->whereNull('u.deleted_at');

        if (! empty($filters['search'])) {
            $pattern = SearchHelper::wrapContainsPattern(strtolower(trim((string) $filters['search'])));
            $query->where(function ($sub) use ($pattern): void {
                $sub->whereRaw("LOWER(u.email) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(u.first_name) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(u.last_name) LIKE ? ESCAPE '!'", [$pattern]);
            });
        }

        if (! empty($filters['status'])) {
            $query->where('s.code', trim((string) $filters['status']));
        }

        if (! empty($filters['roleId'])) {
            $roleId = (string) $filters['roleId'];
            $query->whereExists(function ($sub) use ($roleId): void {
                $sub->selectRaw('1')
                    ->from('user_roles as ur')
                    ->whereColumn('ur.user_id', 'u.id')
                    ->where('ur.role_id', $roleId);
            });
        }

        $total = (clone $query)->count('u.id');
        $rows = $query
            ->orderBy($sortBy, $sortOrder)
            ->orderBy('u.id', 'asc')
            ->offset(($page - 1) * $limit)
            ->limit($limit)
            ->get();

        $rolesByUser = $this->loadRolesForUsers($rows->pluck('id')->map(fn ($v) => (string) $v)->all());

        return [
            'items' => $rows->map(fn (object $row): array => $this->mapUserRow($row, $rolesByUser[(string) $row->id] ?? []))->all(),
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
        $row = DB::table('users as u')
            ->join('statuses as s', 's.id', '=', 'u.status_id')
            ->select([
                'u.id',
                'u.email',
                'u.first_name',
                'u.last_name',
                's.code as status',
                'u.last_login_at',
                'u.created_at',
                'u.updated_at',
            ])
            ->where('u.id', $uuid)
            ->whereNull('u.deleted_at')
            ->first();

        if ($row === null) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.userNotFound'),
            );
        }

        $rolesByUser = $this->loadRolesForUsers([(string) $row->id]);

        return $this->mapUserRow($row, $rolesByUser[(string) $row->id] ?? []);
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array<string, mixed>
     */
    public function create(array $data, AuthenticatedUser $actor, array $meta): array
    {
        $email = strtolower(trim((string) $data['email']));
        if (DB::table('users')->where('email', $email)->exists()) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.emailAlreadyExists'),
            );
        }

        $status = $this->statusesService->resolveStatusId('user', isset($data['status']) ? (string) $data['status'] : 'active');
        /** @var list<string> $roleIds */
        $roleIds = array_values($data['roleIds'] ?? []);
        $assignedRoles = $this->roleService->assertAssignableRoles($roleIds, $actor);

        $passwordHash = Hash::make((string) $data['password']);
        $firstName = trim((string) $data['firstName']);
        $lastName = trim((string) $data['lastName']);

        $userId = DatabaseHelper::runWithUniqueConflict(function () use (
            $email,
            $passwordHash,
            $firstName,
            $lastName,
            $status,
            $roleIds,
            $assignedRoles,
            $actor,
            $meta,
        ): string {
            return DB::transaction(function () use (
                $email,
                $passwordHash,
                $firstName,
                $lastName,
                $status,
                $roleIds,
                $assignedRoles,
                $actor,
                $meta,
            ): string {
                $user = User::query()->create([
                    'email' => $email,
                    'password_hash' => $passwordHash,
                    'first_name' => $firstName,
                    'last_name' => $lastName,
                    'status_id' => $status['id'],
                    'token_version' => 1,
                ]);

                if ($roleIds !== []) {
                    $user->roles()->sync($roleIds);
                }

                $this->auditService->record([
                    'actorId' => $actor->id,
                    'action' => 'USER_CREATED',
                    'resourceType' => 'user',
                    'resourceId' => $user->id,
                    'changes' => [
                        'after' => [
                            'id' => $user->id,
                            'email' => $email,
                            'firstName' => $firstName,
                            'lastName' => $lastName,
                            'status' => $status['code'],
                            'roles' => array_column($assignedRoles, 'name'),
                        ],
                    ],
                    'ipAddress' => $meta['ipAddress'],
                    'userAgent' => $meta['userAgent'],
                    'requestId' => $meta['requestId'],
                ]);

                return $user->id;
            });
        }, 'api.errors.emailAlreadyExists');

        return $this->findOne($userId);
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
        $this->assertCanManageTargetUser($before, $actor);

        if (isset($data['status']) && $uuid === $actor->id) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.cannotChangeOwnStatus'),
            );
        }

        $resolvedStatus = isset($data['status'])
            ? $this->statusesService->resolveStatusId('user', (string) $data['status'])
            : null;

        $now = CarbonImmutable::now('UTC');
        $nextFirstName = isset($data['firstName']) ? trim((string) $data['firstName']) : $before['firstName'];
        $nextLastName = isset($data['lastName']) ? trim((string) $data['lastName']) : $before['lastName'];
        $nextStatus = $resolvedStatus['code'] ?? $before['status'];
        $shouldRevoke = $resolvedStatus !== null && in_array($resolvedStatus['code'], ['inactive', 'suspended'], true);

        DB::transaction(function () use (
            $uuid,
            $before,
            $resolvedStatus,
            $nextFirstName,
            $nextLastName,
            $nextStatus,
            $shouldRevoke,
            $now,
            $actor,
            $meta,
        ): void {
            $update = [
                'first_name' => $nextFirstName,
                'last_name' => $nextLastName,
                'updated_at' => $now,
            ];
            if ($resolvedStatus !== null) {
                $update['status_id'] = $resolvedStatus['id'];
            }
            if ($shouldRevoke) {
                $update['token_version'] = DB::raw('token_version + 1');
            }

            DB::table('users')
                ->where('id', $uuid)
                ->whereNull('deleted_at')
                ->update($update);

            if ($shouldRevoke) {
                $this->refreshTokenService->revokeAllForUser($uuid, $now);
            }

            $this->auditService->record([
                'actorId' => $actor->id,
                'action' => 'USER_UPDATED',
                'resourceType' => 'user',
                'resourceId' => $uuid,
                'changes' => [
                    'before' => [
                        'firstName' => $before['firstName'],
                        'lastName' => $before['lastName'],
                        'status' => $before['status'],
                    ],
                    'after' => [
                        'firstName' => $nextFirstName,
                        'lastName' => $nextLastName,
                        'status' => $nextStatus,
                    ],
                ],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });

        return $this->findOne($uuid);
    }

    /**
     * @param  list<string>  $roleIds
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array<string, mixed>
     */
    public function assignRoles(string $id, array $roleIds, AuthenticatedUser $actor, array $meta): array
    {
        $uuid = UuidHelper::requireValid($id);
        $before = $this->findOne($uuid);
        $this->assertCanManageTargetUser($before, $actor);

        if ($uuid === $actor->id) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.cannotModifyOwnRoles'),
            );
        }

        $assignedRoles = $this->roleService->assertAssignableRoles($roleIds, $actor);

        DB::transaction(function () use ($uuid, $before, $roleIds, $assignedRoles, $actor, $meta): void {
            /** @var User $userModel */
            $userModel = User::query()->findOrFail($uuid);
            $userModel->roles()->sync($roleIds);

            $this->auditService->record([
                'actorId' => $actor->id,
                'action' => 'USER_ROLES_UPDATED',
                'resourceType' => 'user',
                'resourceId' => $uuid,
                'changes' => [
                    'before' => ['roles' => array_column($before['roles'], 'name')],
                    'after' => ['roles' => array_column($assignedRoles, 'name')],
                ],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });

        return $this->findOne($uuid);
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     */
    public function remove(string $id, AuthenticatedUser $actor, array $meta): void
    {
        $uuid = UuidHelper::requireValid($id);
        $before = $this->findOne($uuid);
        $this->assertCanManageTargetUser($before, $actor);

        if ($uuid === $actor->id) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.cannotDeleteSelf'),
            );
        }

        $now = CarbonImmutable::now('UTC');
        $liberatedEmail = RequestContext::archiveDeletedEmail($before['email']);

        DB::transaction(function () use ($uuid, $before, $liberatedEmail, $now, $actor, $meta): void {
            DB::table('users')
                ->where('id', $uuid)
                ->whereNull('deleted_at')
                ->update([
                    'email' => $liberatedEmail,
                    'deleted_at' => $now,
                    'updated_at' => $now,
                    'token_version' => DB::raw('token_version + 1'),
                ]);

            $this->refreshTokenService->revokeAllForUser($uuid, $now);

            $this->auditService->record([
                'actorId' => $actor->id,
                'action' => 'USER_DELETED',
                'resourceType' => 'user',
                'resourceId' => $uuid,
                'changes' => [
                    'before' => [
                        'id' => $before['id'],
                        'email' => $before['email'],
                        'firstName' => $before['firstName'],
                        'lastName' => $before['lastName'],
                        'status' => $before['status'],
                        'roles' => array_column($before['roles'], 'name'),
                    ],
                ],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });
    }

    /**
     * @param  array<string, mixed>  $target
     */
    private function assertCanManageTargetUser(array $target, AuthenticatedUser $actor): void
    {
        $roles = $target['roles'] ?? [];
        foreach ($roles as $role) {
            if (($role['name'] ?? null) === 'super_admin' && ! $actor->hasRole('super_admin')) {
                throw new ApiException(
                    errorCode: ErrorCodes::FORBIDDEN,
                    statusCode: 403,
                    message: __('api.errors.superAdminProtected'),
                );
            }
        }
    }

    /**
     * @param  list<string>  $userIds
     * @return array<string, list<array{id: string, name: string, displayName: string}>>
     */
    private function loadRolesForUsers(array $userIds): array
    {
        if ($userIds === []) {
            return [];
        }

        $rows = DB::table('user_roles as ur')
            ->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->select(['ur.user_id', 'r.id', 'r.name', 'r.display_name'])
            ->whereIn('ur.user_id', $userIds)
            ->orderBy('r.name')
            ->get();

        $map = [];
        foreach ($rows as $row) {
            $map[(string) $row->user_id][] = [
                'id' => (string) $row->id,
                'name' => (string) $row->name,
                'displayName' => (string) $row->display_name,
            ];
        }

        return $map;
    }

    /**
     * @param  list<array{id: string, name: string, displayName: string}>  $roles
     * @return array<string, mixed>
     */
    private function mapUserRow(object $row, array $roles): array
    {
        return [
            'id' => (string) $row->id,
            'email' => (string) $row->email,
            'firstName' => (string) $row->first_name,
            'lastName' => (string) $row->last_name,
            'status' => (string) $row->status,
            'lastLoginAt' => DateHelper::toIsoString($row->last_login_at),
            'createdAt' => DateHelper::toIsoString($row->created_at),
            'updatedAt' => DateHelper::toIsoString($row->updated_at),
            'roles' => $roles,
        ];
    }
}
