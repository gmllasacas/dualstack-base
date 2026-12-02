<?php

namespace Tests\Unit;

use App\Support\TrustedProxyHelper;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

class TrustedProxyHelperTest extends TestCase
{
    public function test_parses_explicit_trust_proxy_variants(): void
    {
        $this->assertSame([], TrustedProxyHelper::resolveProxies(false));
        $this->assertSame([], TrustedProxyHelper::resolveProxies('false'));
        $this->assertSame([], TrustedProxyHelper::resolveProxies(''));
        $this->assertSame(['10.0.0.1', '192.168.1.0/24'], TrustedProxyHelper::resolveProxies('10.0.0.1, 192.168.1.0/24'));
    }

    public function test_rejects_wildcard_and_boolean_true_proxy_values(): void
    {
        foreach ([true, 1, 'true', '1', 'on', 'yes', '*', '127.0.0.1, *'] as $invalid) {
            try {
                TrustedProxyHelper::resolveProxies($invalid);
                $this->fail('Expected InvalidArgumentException for wildcard/boolean TRUST_PROXY value.');
            } catch (InvalidArgumentException) {
                $this->addToAssertionCount(1);
            }
        }
    }
}
