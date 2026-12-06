<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiException;
use App\Exceptions\ExceptionRenderer;
use App\Http\Controllers\Controller;
use App\Http\Requests\ChangeEmailRequest;
use App\Http\Requests\ChangePasswordRequest;
use App\Http\Requests\LoginRequest;
use App\Http\Requests\UpdateProfileRequest;
use App\Services\AuthService;
use App\Services\ConfigurationService;
use App\Support\ApiResponse;
use App\Support\AuthenticatedUser;
use App\Support\RequestContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Cookie;

class AuthController extends Controller
{
    public function __construct(
        private readonly AuthService $authService,
        private readonly ConfigurationService $configurationService,
    ) {}

    public function login(LoginRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $result = $this->authService->login(
            (string) $validated['email'],
            (string) $validated['password'],
            RequestContext::metadata($request),
            (bool) ($validated['rememberMe'] ?? false),
        );

        return ApiResponse::success($result['response'], 200, $request)
            ->withCookie($this->buildRefreshCookie($result['refreshToken'], $result['rememberMe']));
    }

    public function refresh(Request $request): JsonResponse
    {
        $cookieName = (string) config('contract.cookie.refresh_name', 'refresh_token');
        $rawCookie = $request->cookies->get($cookieName);
        $rawToken = is_string($rawCookie) ? $rawCookie : null;

        try {
            $result = $this->authService->refresh($rawToken, RequestContext::metadata($request));

            return ApiResponse::success($result['response'], 200, $request)
                ->withCookie($this->buildRefreshCookie($result['refreshToken'], $result['rememberMe']));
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

    public function updateProfile(UpdateProfileRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $validated = $request->validated();

        return ApiResponse::success(
            $this->authService->updateProfile(
                $authUser,
                (string) $validated['firstName'],
                (string) $validated['lastName'],
                RequestContext::metadata($request),
            ),
            200,
            $request,
        );
    }

    public function changeEmail(ChangeEmailRequest $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $validated = $request->validated();

        return ApiResponse::success(
            $this->authService->changeEmail(
                $authUser,
                (string) $validated['email'],
                (string) $validated['currentPassword'],
                RequestContext::metadata($request),
            ),
            200,
            $request,
        );
    }

    public function myActivity(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'page' => ['sometimes', 'integer', 'min:1'],
            'limit' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'sortOrder' => ['sometimes', 'string', 'in:asc,desc'],
        ]);

        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $result = $this->authService->myActivity($authUser, $validated);

        return ApiResponse::paginated(
            $result['items'],
            $result['page'],
            $result['limit'],
            $result['total'],
            $request,
        );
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

    public function uploadAvatar(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:png,jpg,jpeg,webp', 'max:2048'],
        ]);

        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        /** @var UploadedFile $file */
        $file = $request->file('file');

        return ApiResponse::success(
            $this->authService->uploadAvatar($authUser, $file, RequestContext::metadata($request)),
            200,
            $request,
        );
    }

    public function removeAvatar(Request $request): JsonResponse
    {
        /** @var AuthenticatedUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $this->authService->removeAvatar($authUser, RequestContext::metadata($request));

        return ApiResponse::success(['success' => true], 200, $request);
    }

    public function avatar(string $filename): BinaryFileResponse
    {
        $asset = $this->authService->resolveAvatarAsset($filename);

        return response()->file($asset['filePath'], [
            'Content-Type' => $asset['contentType'],
            'X-Content-Type-Options' => 'nosniff',
            'Cross-Origin-Resource-Policy' => 'cross-origin',
            'Cache-Control' => 'public, max-age=31536000, immutable',
        ]);
    }

    private function buildRefreshCookie(string $rawToken, bool $rememberMe = false): Cookie
    {
        $ttl = $this->configurationService->getInt('security.refresh_token_ttl', 604800);

        return Cookie::create(
            name: (string) config('contract.cookie.refresh_name', 'refresh_token'),
            value: $rawToken,
            expire: $rememberMe ? time() + $ttl : 0,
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
