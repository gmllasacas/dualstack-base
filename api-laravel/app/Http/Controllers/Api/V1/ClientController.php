<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\CreateClientRequest;
use App\Http\Requests\ListClientsRequest;
use App\Http\Requests\UpdateClientRequest;
use App\Services\ClientService;
use App\Support\ApiResponse;
use App\Support\AuthenticatedUser;
use App\Support\RequestContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ClientController extends Controller
{
    public function __construct(
        private readonly ClientService $clientService,
    ) {}

    public function index(ListClientsRequest $request): JsonResponse
    {
        $result = $this->clientService->findAll($request->validated());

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
        return ApiResponse::success($this->clientService->findOne($id), 200, $request);
    }

    public function store(CreateClientRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $created = $this->clientService->create(
            $request->validated(),
            $authUser,
            RequestContext::metadata($request),
        );

        return ApiResponse::success($created, 201, $request);
    }

    public function update(UpdateClientRequest $request, string $id): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $updated = $this->clientService->update(
            $id,
            $request->validated(),
            $authUser,
            RequestContext::metadata($request),
        );

        return ApiResponse::success($updated, 200, $request);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $this->clientService->remove($id, $authUser, RequestContext::metadata($request));

        return ApiResponse::success(['success' => true], 200, $request);
    }
}
