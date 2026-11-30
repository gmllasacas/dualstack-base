<?php

namespace App\Exceptions;

use App\Support\ErrorCodes;
use Symfony\Component\HttpKernel\Exception\HttpException;

class ApiException extends HttpException
{
    /**
     * @param  array<int, array{field: string, message: string}>  $details
     * @param  array<string, string>  $headers
     */
    public function __construct(
        public readonly string $errorCode,
        int $statusCode,
        ?string $message = null,
        public readonly array $details = [],
        ?\Throwable $previous = null,
        array $headers = [],
    ) {
        $resolvedMessage = $message ?? __(ErrorCodes::defaultTranslationKey($errorCode));

        parent::__construct($statusCode, $resolvedMessage, $previous, $headers);
    }
}
