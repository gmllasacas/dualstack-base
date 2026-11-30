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

    public static function parseBoundary(string $value, string $boundary): CarbonImmutable
    {
        $trimmed = trim($value);
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $trimmed) === 1) {
            return $boundary === 'start'
                ? CarbonImmutable::parse($trimmed.'T00:00:00.000Z', 'UTC')
                : CarbonImmutable::parse($trimmed.'T23:59:59.999Z', 'UTC');
        }

        return CarbonImmutable::parse($trimmed)->utc();
    }
}
