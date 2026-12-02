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
}
