<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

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
    }
}
