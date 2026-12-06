<?php

namespace App\Support;

use App\Services\ConfigurationService;
use Illuminate\Support\Facades\Hash;

final class PasswordPolicy
{
    public const MIN_FLOOR = 8;

    public const MIN_LENGTH = 10;

    public const MAX_UTF8_BYTES = 72;

    // Valid precomputed 60-char bcrypt hash ($2y$12$) for constant-time dummy verification on missing users.
    public const DUMMY_BCRYPT_HASH = '$2y$12$8GRatRNISnkEL.8ebDp0iuI1PCG79ZN6leexqNNfgPR9wSGsAleDK';

    /**
     * Verifies bcrypt hashes produced by both PHP ($2y$) and Node.js ($2b$).
     */
    public static function verify(string $plain, string $hash): bool
    {
        $normalized = str_starts_with($hash, '$2b$')
            ? '$2y$'.substr($hash, 4)
            : $hash;

        return Hash::check($plain, $normalized);
    }

    public static function resolveMinLength(?ConfigurationService $configurationService = null): int
    {
        $raw = $configurationService?->getInt('security.password_min_length', self::MIN_LENGTH) ?? self::MIN_LENGTH;

        return max(self::MIN_FLOOR, min(self::MAX_UTF8_BYTES, $raw));
    }

    /**
     * @return array<int, mixed>
     */
    public static function rules(?int $minLength = null): array
    {
        $effectiveMin = max(self::MIN_FLOOR, min(self::MAX_UTF8_BYTES, $minLength ?? self::MIN_LENGTH));

        return [
            'required',
            'string',
            'min:'.$effectiveMin,
            static function (string $attribute, mixed $value, \Closure $fail): void {
                if (! is_string($value) || strlen($value) > self::MAX_UTF8_BYTES) {
                    $fail(__('api.validation.passwordMaxBytes'));
                }
            },
        ];
    }

    public static function assertPasswordRuleMessage(): void
    {
        // Marker helper for shared validation constants; rules() attaches exact UTF-8 byte checks.
    }
}
