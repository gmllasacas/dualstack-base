<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Services\AuthService;
use App\Services\JwtService;
use App\Support\ErrorCodes;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Validates HS256 Bearer JWT, checks DB token_version & user status, and hydrates permissions.
 */
class JwtAuthMiddleware
{
    public function __construct(
        private readonly JwtService $jwtService,
        private readonly AuthService $authService,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        $bearer = $request->bearerToken();
        if (! is_string($bearer) || trim($bearer) === '') {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        $claims = $this->jwtService->decodeAccessToken(trim($bearer));
        $authUser = $this->authService->loadAuthenticatedUser($claims['sub']);

        if ($authUser === null || $authUser->tokenVersion !== $claims['tv']) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        if ($authUser->status !== 'active') {
            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.accountInactive'),
            );
        }

        $request->attributes->set('authUser', $authUser);
        $request->setUserResolver(static fn () => User::query()->find($authUser->id));

        return $next($request);
    }
}
