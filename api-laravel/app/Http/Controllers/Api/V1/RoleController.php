<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\CreateRoleRequest;
use App\Http\Requests\ListRolesRequest;
use App\Http\Requests\UpdateRoleRequest;
use App\Services\RoleService;
use App\Support\ApiResponse;
use App\Support\AuthenticatedUser;
use App\Support\RequestContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class RoleController extends Controller
{
    public function __construct(
        private readonly RoleService $roleService,
    ) {}

    public function index(ListRolesRequest $request): JsonResponse
    {
        $result = $this->roleService->findAll($request->validated());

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
        return ApiResponse::success($this->roleService->findOne($id), 200, $request);
    }

    public function store(CreateRoleRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $created = $this->roleService->create(
            $request->validated(),
            $authUser,
            RequestContext::metadata($request),
        );

        return ApiResponse::success($created, 201, $request);
    }

    public function update(UpdateRoleRequest $request, string $id): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $updated = $this->roleService->update(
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
        $this->roleService->remove($id, $authUser, RequestContext::metadata($request));

        return ApiResponse::success(['success' => true], 200, $request);
    }
}
