<?php

namespace App\Support;

use App\Exceptions\ApiException;
use Illuminate\Support\Str;

final class UuidHelper
{
    public static function generateV7(): string
    {
        return Str::uuid7()->toString();
    }

    public static function isValid(?string $value): bool
    {
        if (! is_string($value) || trim($value) === '') {
            return false;
        }

        return Str::isUuid(trim($value));
    }

    public static function requireValid(string $value): string
    {
        $trimmed = trim($value);
        if (! self::isValid($trimmed)) {
            throw new ApiException(
                errorCode: ErrorCodes::BAD_REQUEST,
                statusCode: 400,
                message: __('api.errors.invalidUuidParam'),
            );
        }

        return strtolower($trimmed);
    }
}
