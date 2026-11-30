<?php

namespace App\Support;

final class ErrorCodes
{
    public const BAD_REQUEST = 'BAD_REQUEST';

    public const UNAUTHORIZED = 'UNAUTHORIZED';

    public const TOKEN_EXPIRED = 'TOKEN_EXPIRED';

    public const FORBIDDEN = 'FORBIDDEN';

    public const NOT_FOUND = 'NOT_FOUND';

    public const CONFLICT = 'CONFLICT';

    public const VALIDATION_ERROR = 'VALIDATION_ERROR';

    public const RATE_LIMITED = 'RATE_LIMITED';

    public const INTERNAL_ERROR = 'INTERNAL_ERROR';

    private const STATUS_MAP = [
        400 => self::BAD_REQUEST,
        401 => self::UNAUTHORIZED,
        403 => self::FORBIDDEN,
        404 => self::NOT_FOUND,
        409 => self::CONFLICT,
        422 => self::VALIDATION_ERROR,
        429 => self::RATE_LIMITED,
        500 => self::INTERNAL_ERROR,
    ];

    public static function mapStatusToCode(int $statusCode): string
    {
        return self::STATUS_MAP[$statusCode] ?? self::INTERNAL_ERROR;
    }

    public static function defaultTranslationKey(string $code): string
    {
        return match ($code) {
            self::BAD_REQUEST => 'api.errors.badRequest',
            self::UNAUTHORIZED => 'api.errors.unauthorized',
            self::TOKEN_EXPIRED => 'api.errors.tokenExpired',
            self::FORBIDDEN => 'api.errors.forbidden',
            self::NOT_FOUND => 'api.errors.notFound',
            self::CONFLICT => 'api.errors.conflict',
            self::VALIDATION_ERROR => 'api.errors.validationFailed',
            self::RATE_LIMITED => 'api.errors.rateLimited',
            default => 'api.errors.internalError',
        };
    }
}
