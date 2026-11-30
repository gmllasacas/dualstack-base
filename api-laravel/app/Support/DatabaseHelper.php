<?php

namespace App\Support;

use App\Exceptions\ApiException;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;

final class DatabaseHelper
{
    public static function isUniqueConstraintError(\Throwable $exception): bool
    {
        if ($exception instanceof UniqueConstraintViolationException) {
            return true;
        }

        if ($exception instanceof QueryException) {
            $sqlState = (string) ($exception->errorInfo[0] ?? $exception->getCode());
            $driverCode = $exception->errorInfo[1] ?? null;

            return $sqlState === '23505'
                || ($sqlState === '23000' && in_array($driverCode, [1062, 19], true))
                || $driverCode === 1062;
        }

        return false;
    }

    /**
     * Executes a callback and maps unique constraint races (Postgres 23505, MySQL 1062, SQLite 19)
     * to 409 CONFLICT with a localized message.
     *
     * @template T
     *
     * @param  callable(): T  $work
     * @return T
     */
    public static function runWithUniqueConflict(callable $work, string $translationKey): mixed
    {
        try {
            return $work();
        } catch (\Throwable $e) {
            if (self::isUniqueConstraintError($e)) {
                throw new ApiException(
                    errorCode: ErrorCodes::CONFLICT,
                    statusCode: 409,
                    message: __($translationKey),
                    previous: $e,
                );
            }
            throw $e;
        }
    }
}
