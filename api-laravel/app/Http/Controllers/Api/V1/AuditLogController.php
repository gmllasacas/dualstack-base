<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\ListAuditLogsRequest;
use App\Services\AuditService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditLogController extends Controller
{
    public function __construct(
        private readonly AuditService $auditService,
    ) {}

    public function index(ListAuditLogsRequest $request): JsonResponse
    {
        $result = $this->auditService->findAll($request->validated());

        return ApiResponse::paginated(
            $result['items'],
            $result['page'],
            $result['limit'],
            $result['total'],
            $request,
        );
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return ApiResponse::success($this->auditService->findOne($id), 200, $request);
    }
}
