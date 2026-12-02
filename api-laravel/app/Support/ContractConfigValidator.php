<?php

namespace App\Support;

use InvalidArgumentException;

final class ContractConfigValidator
{
    /**
     * Validates security-critical configuration values on startup.
     */
    public static function validate(): void
    {
        TrustedProxyHelper::resolveProxies(config('contract.trust_proxy', false));

        $corsOrigins = config('cors.allowed_origins', []);
        if (! is_array($corsOrigins) || $corsOrigins === [] || in_array('*', $corsOrigins, true)) {
            throw new InvalidArgumentException('CORS_ORIGINS must specify explicit origins and never "*".');
        }

        $jwtAlgorithm = (string) config('contract.jwt.algorithm', 'HS256');
        if ($jwtAlgorithm !== 'HS256') {
            throw new InvalidArgumentException('JWT_ALGORITHM must be HS256.');
        }

        $jwtSecret = (string) config('contract.jwt.secret', '');
        if (strlen($jwtSecret) < 32) {
            throw new InvalidArgumentException('JWT_SECRET must be at least 32 bytes (256 bits).');
        }

        $sameSite = strtolower((string) config('contract.cookie.same_site', 'lax'));
        if (! in_array($sameSite, ['lax', 'none'], true)) {
            throw new InvalidArgumentException('COOKIE_SAMESITE must be either "lax" or "none".');
        }

        $cookieSecure = (bool) config('contract.cookie.secure', false);
        if ($sameSite === 'none' && ! $cookieSecure) {
            throw new InvalidArgumentException('COOKIE_SECURE must be true when COOKIE_SAMESITE=none.');
        }
    }
}
