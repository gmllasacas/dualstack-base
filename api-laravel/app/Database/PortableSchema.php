<?php

namespace App\Database;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\ColumnDefinition;

final class PortableSchema
{
    public static function timestamp(
        Blueprint $table,
        string $column,
        string $driver,
        bool $nullable = false,
    ): ColumnDefinition {
        $definition = $driver === 'pgsql'
            ? $table->timestampTz($column, 3)
            : $table->dateTime($column, 3);

        return $nullable ? $definition->nullable() : $definition;
    }

    public static function jsonNullable(
        Blueprint $table,
        string $column,
        string $driver,
    ): ColumnDefinition {
        return $driver === 'pgsql'
            ? $table->jsonb($column)->nullable()
            : $table->json($column)->nullable();
    }
}
