<?php

namespace Tests\Unit;

use App\Support\ContractConfigValidator;
use InvalidArgumentException;
use Tests\TestCase;

class ContractConfigValidatorTest extends TestCase
{
    public function test_accepts_valid_testing_configuration(): void
    {
        ContractConfigValidator::validate();
        $this->addToAssertionCount(1);
    }

    public function test_rejects_wildcard_cors_and_empty_cors(): void
    {
        config(['cors.allowed_origins' => ['*']]);
        $this->expectException(InvalidArgumentException::class);
        ContractConfigValidator::validate();
    }

    public function test_rejects_empty_cors_origins(): void
    {
        config(['cors.allowed_origins' => []]);
        $this->expectException(InvalidArgumentException::class);
        ContractConfigValidator::validate();
    }

    public function test_rejects_short_jwt_secret(): void
    {
        config(['contract.jwt.secret' => 'too-short']);
        $this->expectException(InvalidArgumentException::class);
        ContractConfigValidator::validate();
    }

    public function test_rejects_samesite_none_without_secure_cookie(): void
    {
        config([
            'contract.cookie.same_site' => 'none',
            'contract.cookie.secure' => false,
        ]);
        $this->expectException(InvalidArgumentException::class);
        ContractConfigValidator::validate();
    }

    public function test_rejects_debug_or_swagger_enabled_in_production(): void
    {
        config([
            'app.env' => 'production',
            'app.debug' => true,
        ]);
        $this->expectException(InvalidArgumentException::class);
        ContractConfigValidator::validate();
    }

    public function test_rejects_default_seed_passwords_in_production(): void
    {
        config([
            'app.env' => 'production',
            'app.debug' => false,
            'contract.swagger_enabled' => false,
            'contract.health_details' => false,
            'contract.jwt.secret' => 'prod-unique-random-secret-key-at-least-32-chars',
            'contract.seed_super_admin.password' => 'ChangeMe12345!',
        ]);
        $this->expectException(InvalidArgumentException::class);
        ContractConfigValidator::validate();
    }
}
