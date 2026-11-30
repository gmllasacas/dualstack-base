<?php

namespace App\Support;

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
}
