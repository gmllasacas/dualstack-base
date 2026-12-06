<?php

namespace App\Support;

use Carbon\CarbonImmutable;

final class DateHelper
{
    public static function toIsoString(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        if ($value instanceof \DateTimeInterface) {
            return CarbonImmutable::instance($value)
                ->utc()
                ->format('Y-m-d\TH:i:s.v\Z');
        }

        return CarbonImmutable::parse((string) $value, 'UTC')
            ->utc()
            ->format('Y-m-d\TH:i:s.v\Z');
    }

    public static function isValidTimeZone(string $timezone): bool
    {
        return in_array($timezone, \DateTimeZone::listIdentifiers(), true);
    }

    public static function parseBoundary(string $value, string $boundary, ?string $timezone = null): CarbonImmutable
    {
        $trimmed = trim($value);
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $trimmed) === 1) {
            $tz = is_string($timezone) && self::isValidTimeZone($timezone) ? $timezone : 'UTC';
            $time = $boundary === 'start' ? '00:00:00.000' : '23:59:59.999';

            return CarbonImmutable::parse($trimmed.' '.$time, $tz)->utc();
        }

        return CarbonImmutable::parse($trimmed)->utc();
    }
}
