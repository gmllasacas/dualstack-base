<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Support\AuthenticatedUser;
use App\Support\ErrorCodes;
use App\Support\UuidHelper;
use Firebase\JWT\ExpiredException;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;

class JwtService
{
    private const PINNED_ALGORITHM = 'HS256';

    public function __construct(
        private readonly ?ConfigurationService $configurationService = null,
    ) {}

    public function issueAccessToken(AuthenticatedUser $user, ?int $ttlOverride = null): string
    {
        $secret = $this->resolveSecret();
        $now = time();
        $ttl = $ttlOverride ?? ($this->configurationService?->getInt('security.access_token_ttl', 900) ?? 900);

        $payload = [
            'sub' => $user->id,
            'email' => $user->email,
            'jti' => UuidHelper::generateV7(),
            'tv' => $user->tokenVersion,
            'iss' => (string) config('contract.jwt.issuer', 'app-api'),
            'aud' => (string) config('contract.jwt.audience', 'app-web'),
            'iat' => $now,
            'exp' => $now + $ttl,
        ];

        return JWT::encode($payload, $secret, self::PINNED_ALGORITHM);
    }

    /**
     * Verifies HS256 signature, issuer, audience, expiration, and required claims.
     *
     * @return array{sub: string, email: string, jti: string, tv: int, iss: string, aud: string, iat: int, exp: int}
     */
    public function decodeAccessToken(string $token): array
    {
        $secret = $this->resolveSecret();

        try {
            $decoded = JWT::decode($token, new Key($secret, self::PINNED_ALGORITHM));
        } catch (ExpiredException $e) {
            throw new ApiException(
                errorCode: ErrorCodes::TOKEN_EXPIRED,
                statusCode: 401,
                message: __('api.errors.tokenExpired'),
                previous: $e,
            );
        } catch (\Throwable $e) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
                previous: $e,
            );
        }

        $expectedIssuer = (string) config('contract.jwt.issuer', 'app-api');
        $expectedAudience = (string) config('contract.jwt.audience', 'app-web');

        if (
            ! isset($decoded->sub, $decoded->email, $decoded->jti, $decoded->tv, $decoded->iss, $decoded->aud, $decoded->iat, $decoded->exp)
            || ! is_string($decoded->sub)
            || ! is_string($decoded->email)
            || ! is_string($decoded->jti)
            || ! is_int($decoded->tv)
            || ! is_numeric($decoded->iat)
            || ! is_numeric($decoded->exp)
            || (int) $decoded->exp <= 0
            || $decoded->iss !== $expectedIssuer
            || $decoded->aud !== $expectedAudience
        ) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        return [
            'sub' => $decoded->sub,
            'email' => $decoded->email,
            'jti' => $decoded->jti,
            'tv' => $decoded->tv,
            'iss' => (string) $decoded->iss,
            'aud' => (string) $decoded->aud,
            'iat' => (int) $decoded->iat,
            'exp' => (int) $decoded->exp,
        ];
    }

    private function resolveSecret(): string
    {
        $algorithm = (string) config('contract.jwt.algorithm', self::PINNED_ALGORITHM);
        if ($algorithm !== self::PINNED_ALGORITHM) {
            throw new \RuntimeException('JWT_ALGORITHM must be pinned to HS256.');
        }

        $secret = (string) config('contract.jwt.secret', '');
        if (strlen($secret) < 32) {
            throw new \RuntimeException('JWT_SECRET must be at least 32 bytes (256 bits).');
        }

        return $secret;
    }
}
