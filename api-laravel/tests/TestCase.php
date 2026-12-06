<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Schema;

abstract class TestCase extends BaseTestCase
{
    /**
     * @return array<class-string, class-string>
     */
    protected function setUpTraits(): array
    {
        $this->assertIsolatedTestDatabase();

        return parent::setUpTraits();
    }

    private function assertIsolatedTestDatabase(): void
    {
        $connection = (string) config('database.default', '');
        if ($connection === 'sqlite') {
            return;
        }

        $database = (string) config("database.connections.{$connection}.database", '');
        if ($database === '' || ! str_ends_with($database, '_test')) {
            throw new \RuntimeException(
                "Refusing to run tests against non-test database '{$database}' on connection '{$connection}'. ".
                "Configure a '*_test' database in .env.testing or shell environment.",
            );
        }

        // Laravel's migrate:fresh skips db:wipe if the migrations table is absent (e.g., after api-nest E2E ran on *_test).
        if (! Schema::connection($connection)->hasTable('migrations') && Schema::connection($connection)->hasTable('statuses')) {
            $this->artisan('db:wipe', ['--database' => $connection, '--force' => true]);
        }
    }
}
