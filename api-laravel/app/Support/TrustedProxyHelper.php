<?php

namespace App\Support;

final class TrustedProxyHelper
{
    /**
     * Parses TRUST_PROXY config/env values (explicit IP/CIDR list -> array, false/empty -> []).
     * Rejects wildcard/boolean-true values ('*', 'true', '1', 'on', 'yes') to prevent IP spoofing.
     *
     * @return array<int, string>
     */
    public static function resolveProxies(mixed $value): array
    {
        if ($value === true || $value === 1) {
            throw new \InvalidArgumentException('TRUST_PROXY must list explicit proxy IPs/CIDRs or false, never "*" or "true".');
        }

        if (! is_string($value)) {
            return [];
        }

        $trimmed = trim($value);
        if ($trimmed === '' || in_array(strtolower($trimmed), ['false', '0', 'off', 'no'], true)) {
            return [];
        }

        if (in_array(strtolower($trimmed), ['true', '1', 'on', 'yes', '*'], true)) {
            throw new \InvalidArgumentException('TRUST_PROXY must list explicit proxy IPs/CIDRs or false, never "*" or "true".');
        }

        $proxies = array_values(array_filter(array_map(
            static fn (string $item): string => trim($item),
            explode(',', $trimmed),
        )));

        foreach ($proxies as $proxy) {
            if (in_array(strtolower($proxy), ['true', '1', 'on', 'yes', '*'], true)) {
                throw new \InvalidArgumentException('TRUST_PROXY must list explicit proxy IPs/CIDRs or false, never "*" or "true".');
            }
        }

        return $proxies;
    }
}
