<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class ApiResponse
{
    public static function requestId(?Request $request = null): string
    {
        $request ??= request();
        $id = $request?->attributes->get('requestId');

        return is_string($id) && $id !== '' ? $id : UuidHelper::generateV7();
    }

    /**
     * @param  array<string, mixed>  $extraMeta
     * @param  array<string, string>  $headers
     */
    public static function success(
        mixed $data,
        int $status = 200,
        ?Request $request = null,
        array $extraMeta = [],
        array $headers = [],
    ): JsonResponse {
        $requestId = self::requestId($request);

        return response()
            ->json([
                'data' => $data,
                'meta' => array_merge(['requestId' => $requestId], $extraMeta),
            ], $status)
            ->withHeaders(array_merge(['X-Request-Id' => $requestId], $headers));
    }

    /**
     * @param  array<int, mixed>  $items
     * @param  array<string, mixed>  $extraMeta
     */
    public static function paginated(
        array $items,
        int $page,
        int $limit,
        int $total,
        ?Request $request = null,
        array $extraMeta = [],
    ): JsonResponse {
        $totalPages = $limit > 0 ? (int) ceil($total / $limit) : 0;

        return self::success(
            $items,
            200,
            $request,
            array_merge([
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'totalPages' => $totalPages,
            ], $extraMeta),
        );
    }

    /**
     * @param  array<int, array{field: string, message: string}>  $details
     * @param  array<string, string>  $headers
     */
    public static function error(
        string $code,
        string $message,
        int $statusCode,
        array $details = [],
        ?Request $request = null,
        array $headers = [],
    ): JsonResponse {
        $requestId = self::requestId($request);

        return response()
            ->json([
                'error' => [
                    'code' => $code,
                    'message' => $message,
                    'details' => array_values($details),
                ],
                'meta' => [
                    'statusCode' => $statusCode,
                    'requestId' => $requestId,
                    'timestamp' => now('UTC')->format('Y-m-d\TH:i:s.v\Z'),
                ],
            ], $statusCode)
            ->withHeaders(array_merge(['X-Request-Id' => $requestId], $headers));
    }
}
