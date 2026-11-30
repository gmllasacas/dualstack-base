<?php

namespace App\Support;

final class TrustedProxyHelper
{
    /**
     * Parses TRUST_PROXY config/env values ('true'/'1'/'*' -> '*', IP/CIDR list -> array, false/empty -> []).
     *
     * @return array<int, string>|string
     */
    public static function resolveProxies(mixed $value): array|string
    {
        if ($value === true || $value === 1) {
            return '*';
        }

        if (! is_string($value)) {
            return [];
        }

        $trimmed = trim($value);
        if ($trimmed === '' || in_array(strtolower($trimmed), ['false', '0', 'off', 'no'], true)) {
            return [];
        }

        if (in_array(strtolower($trimmed), ['true', '1', 'on', 'yes', '*'], true)) {
            return '*';
        }

        return array_values(array_filter(array_map(
            static fn (string $item): string => trim($item),
            explode(',', $trimmed),
        )));
    }
}
