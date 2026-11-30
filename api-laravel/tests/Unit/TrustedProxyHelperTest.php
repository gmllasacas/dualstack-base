<?php

namespace Tests\Unit;

use App\Support\TrustedProxyHelper;
use PHPUnit\Framework\TestCase;

class TrustedProxyHelperTest extends TestCase
{
    public function test_parses_trust_proxy_variants(): void
    {
        $this->assertSame([], TrustedProxyHelper::resolveProxies(false));
        $this->assertSame([], TrustedProxyHelper::resolveProxies('false'));
        $this->assertSame([], TrustedProxyHelper::resolveProxies(''));
        $this->assertSame('*', TrustedProxyHelper::resolveProxies(true));
        $this->assertSame('*', TrustedProxyHelper::resolveProxies('true'));
        $this->assertSame('*', TrustedProxyHelper::resolveProxies('*'));
        $this->assertSame(['10.0.0.1', '192.168.1.0/24'], TrustedProxyHelper::resolveProxies('10.0.0.1, 192.168.1.0/24'));
    }
}
