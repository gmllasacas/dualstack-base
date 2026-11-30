<?php

namespace App\Http\Middleware;

use App\Support\TrustedProxyHelper;
use Illuminate\Http\Middleware\TrustProxies as BaseTrustProxies;

class TrustProxies extends BaseTrustProxies
{
    /**
     * Resolves trusted proxies dynamically from config('contract.trust_proxy').
     *
     * @return array<int, string>|string|null
     */
    protected function proxies(): array|string|null
    {
        return TrustedProxyHelper::resolveProxies(config('contract.trust_proxy', false));
    }
}
