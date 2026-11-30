<?php

namespace App\Exceptions;

use App\Support\ApiResponse;
use App\Support\ErrorCodes;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Exception\JsonException as HttpJsonException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;

final class ExceptionRenderer
{
    public static function render(\Throwable $exception, Request $request): ?JsonResponse
    {
        if (! $request->is('api/*') && ! $request->expectsJson()) {
            return null;
        }

        if ($exception instanceof ApiException) {
            return ApiResponse::error(
                code: $exception->errorCode,
                message: $exception->getMessage(),
                statusCode: $exception->getStatusCode(),
                details: $exception->details,
                request: $request,
                headers: self::stringifyHeaders($exception->getHeaders()),
            );
        }

        if ($exception instanceof ValidationException) {
            $details = [];
            foreach ($exception->errors() as $field => $messages) {
                foreach ($messages as $msg) {
                    $details[] = [
                        'field' => (string) $field,
                        'message' => (string) $msg,
                    ];
                }
            }

            return ApiResponse::error(
                code: ErrorCodes::VALIDATION_ERROR,
                message: __('api.errors.validationFailed'),
                statusCode: 422,
                details: $details,
                request: $request,
            );
        }

        if ($exception instanceof AuthenticationException) {
            return ApiResponse::error(
                code: ErrorCodes::UNAUTHORIZED,
                message: __('api.errors.unauthorized'),
                statusCode: 401,
                request: $request,
            );
        }

        if ($exception instanceof AuthorizationException || $exception instanceof AccessDeniedHttpException) {
            return ApiResponse::error(
                code: ErrorCodes::FORBIDDEN,
                message: __('api.errors.forbidden'),
                statusCode: 403,
                request: $request,
            );
        }

        if ($exception instanceof ModelNotFoundException || $exception instanceof NotFoundHttpException) {
            return ApiResponse::error(
                code: ErrorCodes::NOT_FOUND,
                message: __('api.errors.notFound'),
                statusCode: 404,
                request: $request,
            );
        }

        if ($exception instanceof ThrottleRequestsException || $exception instanceof TooManyRequestsHttpException) {
            return ApiResponse::error(
                code: ErrorCodes::RATE_LIMITED,
                message: __('api.errors.rateLimited'),
                statusCode: 429,
                request: $request,
                headers: self::stringifyHeaders($exception->getHeaders()),
            );
        }

        if ($exception instanceof HttpJsonException || $exception instanceof \JsonException) {
            return ApiResponse::error(
                code: ErrorCodes::BAD_REQUEST,
                message: __('api.errors.malformedJson'),
                statusCode: 400,
                request: $request,
            );
        }

        if ($exception instanceof HttpExceptionInterface) {
            $statusCode = $exception->getStatusCode();
            if ($statusCode >= 500) {
                return ApiResponse::error(
                    code: ErrorCodes::INTERNAL_ERROR,
                    message: __('api.errors.internalError'),
                    statusCode: 500,
                    request: $request,
                );
            }

            $code = ErrorCodes::mapStatusToCode($statusCode);
            $rawMessage = trim($exception->getMessage());
            $message = $rawMessage !== ''
                ? $rawMessage
                : __(ErrorCodes::defaultTranslationKey($code));

            return ApiResponse::error(
                code: $code,
                message: $message,
                statusCode: $statusCode,
                request: $request,
                headers: self::stringifyHeaders($exception->getHeaders()),
            );
        }

        // Never expose stack traces or raw internal exception messages to API callers.
        return ApiResponse::error(
            code: ErrorCodes::INTERNAL_ERROR,
            message: __('api.errors.internalError'),
            statusCode: 500,
            request: $request,
        );
    }

    /**
     * @param  array<string, mixed>  $headers
     * @return array<string, string>
     */
    private static function stringifyHeaders(array $headers): array
    {
        $result = [];
        foreach ($headers as $key => $value) {
            if (is_array($value)) {
                $result[(string) $key] = implode(', ', array_map('strval', $value));
            } elseif ($value !== null) {
                $result[(string) $key] = (string) $value;
            }
        }

        return $result;
    }
}
