<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\RefreshToken;
use App\Support\ErrorCodes;
use App\Support\UuidHelper;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class RefreshTokenService
{
    public function __construct(
        private readonly AuditService $auditService,
        private readonly ?ConfigurationService $configurationService = null,
    ) {}

    public static function hashToken(string $rawToken): string
    {
        return hash('sha256', $rawToken);
    }

    public static function generateOpaqueToken(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array{id: string, familyId: string, rawToken: string, expiresAt: CarbonImmutable, rememberMe: bool}
     */
    public function issueToken(
        string $userId,
        array $meta,
        ?string $familyId = null,
        bool $rememberMe = false,
    ): array {
        $ttlSeconds = $this->configurationService?->getInt('security.refresh_token_ttl', 604800) ?? 604800;
        $now = CarbonImmutable::now('UTC');
        $expiresAt = $now->addSeconds($ttlSeconds);
        $rawToken = self::generateOpaqueToken();
        $resolvedFamilyId = $familyId ?? UuidHelper::generateV7();

        $token = RefreshToken::query()->create([
            'user_id' => $userId,
            'token_hash' => self::hashToken($rawToken),
            'family_id' => $resolvedFamilyId,
            'expires_at' => $expiresAt,
            'revoked_at' => null,
            'replaced_by_id' => null,
            'ip_address' => $meta['ipAddress'],
            'user_agent' => $meta['userAgent'],
            'remember_me' => $rememberMe,
        ]);

        return [
            'id' => $token->id,
            'familyId' => $resolvedFamilyId,
            'rawToken' => $rawToken,
            'expiresAt' => $expiresAt,
            'rememberMe' => $rememberMe,
        ];
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array{userId: string, issuedToken: array{id: string, familyId: string, rawToken: string, expiresAt: CarbonImmutable, rememberMe: bool}}
     */
    public function rotateToken(string $rawToken, array $meta): array
    {
        $tokenHash = self::hashToken($rawToken);
        $now = CarbonImmutable::now('UTC');

        $existing = DB::table('refresh_tokens')
            ->select(['id', 'user_id', 'family_id', 'expires_at', 'revoked_at', 'remember_me'])
            ->where('token_hash', $tokenHash)
            ->first();

        if ($existing === null) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        if ($existing->revoked_at !== null) {
            $this->handleReuseDetected($existing, $meta, $now);

            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        $expiresAt = CarbonImmutable::parse((string) $existing->expires_at, 'UTC');
        if ($expiresAt->lessThanOrEqualTo($now)) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        $userRow = DB::table('users as u')
            ->join('statuses as s', 's.id', '=', 'u.status_id')
            ->select(['u.id', 's.code as status'])
            ->where('u.id', $existing->user_id)
            ->whereNull('u.deleted_at')
            ->first();

        if ($userRow === null) {
            $this->revokeById((string) $existing->id, $now);

            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        if ($userRow->status !== 'active') {
            $this->revokeById((string) $existing->id, $now);

            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.accountInactive'),
            );
        }

        $issuedToken = DB::transaction(function () use ($existing, $meta, $now): array {
            $next = $this->issueToken(
                (string) $existing->user_id,
                $meta,
                (string) $existing->family_id,
                (bool) ($existing->remember_me ?? false),
            );

            $updated = DB::table('refresh_tokens')
                ->where('id', $existing->id)
                ->whereNull('revoked_at')
                ->update([
                    'revoked_at' => $now,
                    'replaced_by_id' => $next['id'],
                ]);

            if ($updated === 0) {
                throw new ApiException(
                    errorCode: ErrorCodes::UNAUTHORIZED,
                    statusCode: 401,
                    message: __('api.errors.unauthorized'),
                );
            }

            return $next;
        });

        return [
            'userId' => (string) $existing->user_id,
            'issuedToken' => $issuedToken,
        ];
    }

    public function revokeByRawToken(string $rawToken): void
    {
        DB::table('refresh_tokens')
            ->where('token_hash', self::hashToken($rawToken))
            ->whereNull('revoked_at')
            ->update(['revoked_at' => CarbonImmutable::now('UTC')]);
    }

    public function revokeAllForUser(string $userId, ?CarbonImmutable $now = null): void
    {
        DB::table('refresh_tokens')
            ->where('user_id', $userId)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => $now ?? CarbonImmutable::now('UTC')]);
    }

    private function revokeById(string $id, CarbonImmutable $now): void
    {
        DB::table('refresh_tokens')
            ->where('id', $id)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => $now]);
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     */
    private function handleReuseDetected(object $token, array $meta, CarbonImmutable $now): void
    {
        DB::transaction(function () use ($token, $meta, $now): void {
            DB::table('refresh_tokens')
                ->where('family_id', $token->family_id)
                ->whereNull('revoked_at')
                ->update(['revoked_at' => $now]);

            $this->auditService->record([
                'actorId' => (string) $token->user_id,
                'action' => 'AUTH_TOKEN_REUSE_DETECTED',
                'resourceType' => 'refresh_token',
                'resourceId' => (string) $token->id,
                'metadata' => ['familyId' => (string) $token->family_id],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });
    }
}
