<?php

namespace App\Support;

final class ExportSanitizer
{
    private const FORMULA_PREFIX_PATTERN = '/^[=+\-@\t\r]/';

    public static function stringify(mixed $value): string
    {
        if ($value === null) {
            return '';
        }
        if (is_string($value)) {
            return $value;
        }
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if (is_int($value) || is_float($value)) {
            return (string) $value;
        }
        if ($value instanceof \DateTimeInterface) {
            return DateHelper::toIsoString($value) ?? '';
        }
        if (is_array($value) || is_object($value)) {
            return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?: '';
        }

        return '';
    }

    /**
     * Neutralizes CSV/XLSX formula injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`)
     * by prepending a single quote (`'`), matching CONTRACT.md & OWASP guidance.
     */
    public static function sanitizeSpreadsheetCell(mixed $value): string
    {
        $raw = self::stringify($value);

        return preg_match(self::FORMULA_PREFIX_PATTERN, $raw) === 1
            ? "'".$raw
            : $raw;
    }

    /**
     * Escapes HTML special characters for safe PDF template rendering.
     */
    public static function escapeHtml(mixed $value): string
    {
        return htmlspecialchars(self::stringify($value), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    public static function formatCsvLine(array $cells): string
    {
        $encoded = array_map(static function (mixed $cell): string {
            $safe = self::sanitizeSpreadsheetCell($cell);

            return '"'.str_replace('"', '""', $safe).'"';
        }, $cells);

        return implode(',', $encoded)."\n";
    }
}
