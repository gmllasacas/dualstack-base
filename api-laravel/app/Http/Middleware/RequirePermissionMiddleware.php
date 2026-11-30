<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Support\AuthenticatedUser;
use App\Support\ErrorCodes;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Enforces that the authenticated user holds all required permission keys.
 */
class RequirePermissionMiddleware
{
    public function handle(Request $request, Closure $next, string ...$requiredPermissions): Response
    {
        /** @var AuthenticatedUser|null $authUser */
        $authUser = $request->attributes->get('authUser');

        if ($authUser === null) {
            throw new ApiException(
                errorCode: ErrorCodes::UNAUTHORIZED,
                statusCode: 401,
                message: __('api.errors.unauthorized'),
            );
        }

        foreach ($requiredPermissions as $permission) {
            if (! $authUser->hasPermission($permission)) {
                throw new ApiException(
                    errorCode: ErrorCodes::FORBIDDEN,
                    statusCode: 403,
                    message: __('api.errors.forbidden'),
                );
            }
        }

        return $next($request);
    }
}
