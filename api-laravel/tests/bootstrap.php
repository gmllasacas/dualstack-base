<?php

declare(strict_types=1);

$root = dirname(__DIR__);

require $root.'/vendor/autoload.php';

// When .env.testing is absent (e.g., fresh CI checkout), seed unset env vars from .env.testing.example.
if (! file_exists($root.'/.env.testing') && file_exists($root.'/.env.testing.example')) {
    Dotenv\Dotenv::createImmutable($root, '.env.testing.example')->safeLoad();
}
