<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\CreateReportExportRequest;
use App\Http\Requests\ListReportExportsRequest;
use App\Http\Requests\ReportsSummaryRequest;
use App\Services\ReportService;
use App\Support\ApiResponse;
use App\Support\AuthenticatedUser;
use App\Support\RequestContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class ReportController extends Controller
{
    public function __construct(
        private readonly ReportService $reportService,
    ) {}

    public function summary(ReportsSummaryRequest $request): JsonResponse
    {
        return ApiResponse::success(
            $this->reportService->getSummary($request->validated()),
            200,
            $request,
        );
    }

    public function indexExports(ListReportExportsRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $result = $this->reportService->listExports($request->validated(), $authUser);

        return ApiResponse::paginated(
            $result['items'],
            $result['page'],
            $result['limit'],
            $result['total'],
            $request,
        );
    }

    public function storeExport(CreateReportExportRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $created = $this->reportService->createExport(
            $request->validated(),
            $authUser,
            RequestContext::metadata($request),
        );

        return ApiResponse::success($created, 202, $request);
    }

    public function showExport(Request $request, string $id): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');

        return ApiResponse::success(
            $this->reportService->findOneExport($id, $authUser),
            200,
            $request,
        );
    }

    public function downloadExport(Request $request, string $id): BinaryFileResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $payload = $this->reportService->prepareDownload(
            $id,
            $authUser,
            RequestContext::metadata($request),
        );

        return response()->download(
            $payload['fullPath'],
            $payload['fileName'],
            [
                'Content-Type' => $payload['contentType'],
                'X-Request-Id' => ApiResponse::requestId($request),
            ],
        );
    }
}
