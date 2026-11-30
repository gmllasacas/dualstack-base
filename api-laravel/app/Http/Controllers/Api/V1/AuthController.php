<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiException;
use App\Exceptions\ExceptionRenderer;
use App\Http\Controllers\Controller;
use App\Http\Requests\ChangePasswordRequest;
use App\Http\Requests\LoginRequest;
use App\Services\AuthService;
use App\Support\ApiResponse;
use App\Support\AuthenticatedUser;
use App\Support\RequestContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Cookie;

class AuthController extends Controller
{
    public function __construct(
        private readonly AuthService $authService,
    ) {}

    public function login(LoginRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $result = $this->authService->login(
            (string) $validated['email'],
            (string) $validated['password'],
            RequestContext::metadata($request),
        );

        return ApiResponse::success($result['response'], 200, $request)
            ->withCookie($this->buildRefreshCookie($result['refreshToken']));
    }

    public function refresh(Request $request): JsonResponse
    {
        $cookieName = (string) config('contract.cookie.refresh_name', 'refresh_token');
        $rawCookie = $request->cookies->get($cookieName);
        $rawToken = is_string($rawCookie) ? $rawCookie : null;

        try {
            $result = $this->authService->refresh($rawToken, RequestContext::metadata($request));

            return ApiResponse::success($result['response'], 200, $request)
                ->withCookie($this->buildRefreshCookie($result['refreshToken']));
        } catch (ApiException $e) {
            $rendered = ExceptionRenderer::render($e, $request);

            return ($rendered ?? ApiResponse::error($e->errorCode, $e->getMessage(), $e->getStatusCode(), $e->details, $request))
                ->withCookie($this->buildClearedRefreshCookie());
        }
    }

    public function logout(Request $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $cookieName = (string) config('contract.cookie.refresh_name', 'refresh_token');
        $rawCookie = $request->cookies->get($cookieName);
        $rawToken = is_string($rawCookie) ? $rawCookie : null;

        $this->authService->logout($authUser, $rawToken, RequestContext::metadata($request));

        return ApiResponse::success(['success' => true], 200, $request)
            ->withCookie($this->buildClearedRefreshCookie());
    }

    public function me(Request $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');

        return ApiResponse::success($this->authService->me($authUser), 200, $request);
    }

    public function changePassword(ChangePasswordRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $validated = $request->validated();

        $this->authService->changePassword(
            $authUser,
            (string) $validated['currentPassword'],
            (string) $validated['newPassword'],
            RequestContext::metadata($request),
        );

        return ApiResponse::success(['success' => true], 200, $request)
            ->withCookie($this->buildClearedRefreshCookie());
    }

    private function buildRefreshCookie(string $rawToken): Cookie
    {
        $ttl = (int) config('contract.jwt.refresh_ttl', 604800);

        return Cookie::create(
            name: (string) config('contract.cookie.refresh_name', 'refresh_token'),
            value: $rawToken,
            expire: time() + $ttl,
            path: '/api/v1/auth',
            domain: config('contract.cookie.domain'),
            secure: (bool) config('contract.cookie.secure', false),
            httpOnly: true,
            raw: false,
            sameSite: (string) config('contract.cookie.same_site', 'lax'),
        );
    }

    private function buildClearedRefreshCookie(): Cookie
    {
        return Cookie::create(
            name: (string) config('contract.cookie.refresh_name', 'refresh_token'),
            value: null,
            expire: 1,
            path: '/api/v1/auth',
            domain: config('contract.cookie.domain'),
            secure: (bool) config('contract.cookie.secure', false),
            httpOnly: true,
            raw: false,
            sameSite: (string) config('contract.cookie.same_site', 'lax'),
        );
    }
}
