<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\HealthService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class HealthController extends Controller
{
    public function __construct(
        private readonly HealthService $healthService,
    ) {}

    /**
     * Liveness and optional database readiness probe.
     */
    public function show(Request $request): JsonResponse
    {
        return ApiResponse::success($this->healthService->check(), 200, $request);
    }
}
