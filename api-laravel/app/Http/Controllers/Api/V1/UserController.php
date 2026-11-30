<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\AssignUserRolesRequest;
use App\Http\Requests\CreateUserRequest;
use App\Http\Requests\ListUsersRequest;
use App\Http\Requests\UpdateUserRequest;
use App\Services\UserService;
use App\Support\ApiResponse;
use App\Support\AuthenticatedUser;
use App\Support\RequestContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class UserController extends Controller
{
    public function __construct(
        private readonly UserService $userService,
    ) {}

    public function index(ListUsersRequest $request): JsonResponse
    {
        $result = $this->userService->findAll($request->validated());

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
        return ApiResponse::success($this->userService->findOne($id), 200, $request);
    }

    public function store(CreateUserRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $created = $this->userService->create(
            $request->validated(),
            $authUser,
            RequestContext::metadata($request),
        );

        return ApiResponse::success($created, 201, $request);
    }

    public function update(UpdateUserRequest $request, string $id): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $updated = $this->userService->update(
            $id,
            $request->validated(),
            $authUser,
            RequestContext::metadata($request),
        );

        return ApiResponse::success($updated, 200, $request);
    }

    public function assignRoles(AssignUserRolesRequest $request, string $id): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $validated = $request->validated();
        $updated = $this->userService->assignRoles(
            $id,
            array_values($validated['roleIds']),
            $authUser,
            RequestContext::metadata($request),
        );

        return ApiResponse::success($updated, 200, $request);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $this->userService->remove($id, $authUser, RequestContext::metadata($request));

        return ApiResponse::success(['success' => true], 200, $request);
    }
}
