<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Support\AuthenticatedUser;
use App\Support\DateHelper;
use App\Support\ErrorCodes;
use App\Support\PasswordPolicy;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class AuthService
{
    public function __construct(
        private readonly JwtService $jwtService,
        private readonly RefreshTokenService $refreshTokenService,
        private readonly AuditService $auditService,
    ) {}

    public function loadAuthenticatedUser(string $userId): ?AuthenticatedUser
    {
        $row = DB::table('users as u')
            ->join('statuses as s', 's.id', '=', 'u.status_id')
            ->select([
                'u.id',
                'u.email',
                'u.first_name',
                'u.last_name',
                's.code as status',
                'u.token_version',
                'u.last_login_at',
            ])
            ->where('u.id', $userId)
            ->whereNull('u.deleted_at')
            ->first();

        if ($row === null) {
            return null;
        }

        ['roles' => $roles, 'permissions' => $permissions] = $this->loadAccess($row->id);

        return new AuthenticatedUser(
            id: (string) $row->id,
            email: (string) $row->email,
            firstName: (string) $row->first_name,
            lastName: (string) $row->last_name,
            status: (string) $row->status,
            tokenVersion: (int) $row->token_version,
            lastLoginAt: DateHelper::toIsoString($row->last_login_at),
            roles: $roles,
            permissions: $permissions,
        );
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array{response: array<string, mixed>, refreshToken: string}
     */
    public function login(string $email, string $password, array $meta): array
    {
        $normalizedEmail = strtolower(trim($email));

        $row = DB::table('users as u')
            ->join('statuses as s', 's.id', '=', 'u.status_id')
            ->select([
                'u.id',
                'u.email',
                'u.password_hash',
                'u.first_name',
                'u.last_name',
                's.code as status',
                'u.token_version',
                'u.last_login_at',
            ])
            ->where('u.email', $normalizedEmail)
            ->whereNull('u.deleted_at')
            ->first();

        if ($row === null) {
            PasswordPolicy::verify($password, PasswordPolicy::DUMMY_BCRYPT_HASH);
            $this->auditService->record([
                'actorId' => null,
                'action' => 'AUTH_LOGIN_FAILED',
                'resourceType' => 'auth',
                'metadata' => ['email' => $normalizedEmail, 'reason' => 'user_not_found'],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);

            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.invalidCredentials'),
            );
        }

        if (! PasswordPolicy::verify($password, (string) $row->password_hash)) {
            $this->auditService->record([
                'actorId' => (string) $row->id,
                'action' => 'AUTH_LOGIN_FAILED',
                'resourceType' => 'user',
                'resourceId' => (string) $row->id,
                'metadata' => ['reason' => 'invalid_password'],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);

            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.invalidCredentials'),
            );
        }

        if ($row->status !== 'active') {
            $this->auditService->record([
                'actorId' => (string) $row->id,
                'action' => 'AUTH_LOGIN_FAILED',
                'resourceType' => 'user',
                'resourceId' => (string) $row->id,
                'metadata' => ['reason' => 'account_not_active', 'status' => (string) $row->status],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);

            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.accountInactive'),
            );
        }

        ['roles' => $roles, 'permissions' => $permissions] = $this->loadAccess((string) $row->id);
        $now = CarbonImmutable::now('UTC');

        $issuedRefresh = DB::transaction(function () use ($row, $meta, $now): array {
            DB::table('users')
                ->where('id', $row->id)
                ->update([
                    'last_login_at' => $now,
                    'updated_at' => $now,
                ]);

            $token = $this->refreshTokenService->issueToken((string) $row->id, $meta);

            $this->auditService->record([
                'actorId' => (string) $row->id,
                'action' => 'AUTH_LOGIN_SUCCESS',
                'resourceType' => 'user',
                'resourceId' => (string) $row->id,
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);

            return $token;
        });

        $authUser = new AuthenticatedUser(
            id: (string) $row->id,
            email: (string) $row->email,
            firstName: (string) $row->first_name,
            lastName: (string) $row->last_name,
            status: (string) $row->status,
            tokenVersion: (int) $row->token_version,
            lastLoginAt: DateHelper::toIsoString($now),
            roles: $roles,
            permissions: $permissions,
        );

        return [
            'response' => [
                'accessToken' => $this->jwtService->issueAccessToken($authUser),
                'tokenType' => 'Bearer',
                'expiresIn' => (int) config('contract.jwt.access_ttl', 900),
                'user' => [
                    'id' => $authUser->id,
                    'email' => $authUser->email,
                    'firstName' => $authUser->firstName,
                    'lastName' => $authUser->lastName,
                    'status' => $authUser->status,
                    'roles' => $authUser->roles,
                    'permissions' => $authUser->permissions,
                ],
            ],
            'refreshToken' => $issuedRefresh['rawToken'],
        ];
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array{response: array<string, mixed>, refreshToken: string}
     */
    public function refresh(?string $rawRefreshToken, array $meta): array
    {
        if ($rawRefreshToken === null || trim($rawRefreshToken) === '') {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        $rotated = $this->refreshTokenService->rotateToken($rawRefreshToken, $meta);
        $user = $this->loadAuthenticatedUser($rotated['userId']);

        if ($user === null || $user->status !== 'active') {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        return [
            'response' => [
                'accessToken' => $this->jwtService->issueAccessToken($user),
                'tokenType' => 'Bearer',
                'expiresIn' => (int) config('contract.jwt.access_ttl', 900),
            ],
            'refreshToken' => $rotated['issuedToken']['rawToken'],
        ];
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     */
    public function logout(AuthenticatedUser $user, ?string $rawRefreshToken, array $meta): void
    {
        $now = CarbonImmutable::now('UTC');

        DB::transaction(function () use ($user, $rawRefreshToken, $meta, $now): void {
            if ($rawRefreshToken !== null && trim($rawRefreshToken) !== '') {
                $this->refreshTokenService->revokeByRawToken($rawRefreshToken);
            }

            DB::table('users')
                ->where('id', $user->id)
                ->update([
                    'token_version' => DB::raw('token_version + 1'),
                    'updated_at' => $now,
                ]);

            $this->auditService->record([
                'actorId' => $user->id,
                'action' => 'AUTH_LOGOUT',
                'resourceType' => 'user',
                'resourceId' => $user->id,
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function me(AuthenticatedUser $user): array
    {
        return [
            'id' => $user->id,
            'email' => $user->email,
            'firstName' => $user->firstName,
            'lastName' => $user->lastName,
            'status' => $user->status,
            'lastLoginAt' => $user->lastLoginAt,
            'roles' => $user->roles,
            'permissions' => $user->permissions,
        ];
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     */
    public function changePassword(
        AuthenticatedUser $user,
        string $currentPassword,
        string $newPassword,
        array $meta,
    ): void {
        $record = User::query()->whereKey($user->id)->first(['id', 'password_hash']);
        if ($record === null) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        if (! PasswordPolicy::verify($currentPassword, (string) $record->password_hash)) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.invalidCurrentPassword'),
            );
        }

        $newHash = Hash::make($newPassword);
        $now = CarbonImmutable::now('UTC');

        DB::transaction(function () use ($user, $newHash, $now, $meta): void {
            DB::table('users')
                ->where('id', $user->id)
                ->update([
                    'password_hash' => $newHash,
                    'token_version' => DB::raw('token_version + 1'),
                    'updated_at' => $now,
                ]);

            $this->refreshTokenService->revokeAllForUser($user->id, $now);

            $this->auditService->record([
                'actorId' => $user->id,
                'action' => 'AUTH_PASSWORD_CHANGED',
                'resourceType' => 'user',
                'resourceId' => $user->id,
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });
    }

    /**
     * @return array{roles: list<string>, permissions: list<string>}
     */
    private function loadAccess(string $userId): array
    {
        $roles = DB::table('user_roles as ur')
            ->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->where('ur.user_id', $userId)
            ->orderBy('r.name')
            ->pluck('r.name')
            ->map(static fn (mixed $value): string => (string) $value)
            ->unique()
            ->values()
            ->all();

        $permissions = DB::table('user_roles as ur')
            ->join('role_permissions as rp', 'rp.role_id', '=', 'ur.role_id')
            ->join('permissions as p', 'p.id', '=', 'rp.permission_id')
            ->where('ur.user_id', $userId)
            ->orderBy('p.key')
            ->pluck('p.key')
            ->map(static fn (mixed $value): string => (string) $value)
            ->unique()
            ->values()
            ->all();

        return [
            'roles' => $roles,
            'permissions' => $permissions,
        ];
    }
}
