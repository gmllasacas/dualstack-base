<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\ListStatusesRequest;
use App\Services\StatusesService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;

class StatusesController extends Controller
{
    public function __construct(
        private readonly StatusesService $statusesService,
    ) {}

    /**
     * List canonical status metadata, optionally filtered by entityType.
     */
    public function index(ListStatusesRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $entityType = isset($validated['entityType']) ? (string) $validated['entityType'] : null;

        return ApiResponse::success(
            $this->statusesService->findAll($entityType),
            200,
            $request,
        );
    }
}
