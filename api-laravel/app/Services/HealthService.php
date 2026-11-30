<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

class HealthService
{
    /**
     * Returns minimal health payload when HEALTH_DETAILS=false or DB probe diagnostics when true.
     *
     * @return array{
     *     status: string,
     *     timestamp: string,
     *     backend?: string,
     *     database?: string
     * }
     */
    public function check(): array
    {
        $timestamp = now('UTC')->format('Y-m-d\TH:i:s.v\Z');

        if (! (bool) config('contract.health_details', false)) {
            return [
                'status' => 'ok',
                'timestamp' => $timestamp,
            ];
        }

        $databaseUp = false;
        try {
            DB::select('SELECT 1');
            $databaseUp = true;
        } catch (\Throwable) {
            $databaseUp = false;
        }

        return [
            'status' => $databaseUp ? 'ok' : 'degraded',
            'backend' => 'laravel',
            'database' => $databaseUp ? 'up' : 'down',
            'timestamp' => $timestamp,
        ];
    }
}
