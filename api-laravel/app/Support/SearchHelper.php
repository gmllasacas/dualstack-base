<?php

namespace App\Support;

final class SearchHelper
{
    public const LIKE_ESCAPE_CHAR = '!';

    /**
     * Escapes SQL LIKE wildcards ('%', '_') and the escape character itself ('!')
     * so user search terms match literally when queried with `LIKE ... ESCAPE '!'`.
     */
    public static function escapeLikePattern(string $value): string
    {
        $escape = self::LIKE_ESCAPE_CHAR;

        return str_replace(
            [$escape, '%', '_'],
            [$escape.$escape, $escape.'%', $escape.'_'],
            $value,
        );
    }

    /**
     * Builds a wrapped LIKE pattern (`%escaped%`) using `!` as escape character.
     */
    public static function wrapContainsPattern(string $value): string
    {
        return '%'.self::escapeLikePattern($value).'%';
    }
}
