<?php

namespace App\Support;

use Illuminate\Http\Request;

final class RequestContext
{
    /**
     * @return array{ipAddress: ?string, userAgent: ?string, requestId: ?string}
     */
    public static function metadata(Request $request): array
    {
        $requestId = $request->attributes->get('requestId');
        $ip = $request->ip();
        $userAgent = $request->userAgent();

        return [
            'ipAddress' => is_string($ip) && $ip !== '' ? substr($ip, 0, 45) : null,
            'userAgent' => is_string($userAgent) && $userAgent !== '' ? mb_substr($userAgent, 0, 512, 'UTF-8') : null,
            'requestId' => is_string($requestId) && UuidHelper::isValid($requestId) ? $requestId : null,
        ];
    }

    /**
     * Generates a liberated archived email address preserving 255-char uniqueness on soft delete.
     */
    public static function archiveDeletedEmail(string $email, ?int $epochMs = null): string
    {
        $suffix = '.delete.'.($epochMs ?? (int) floor(microtime(true) * 1000));
        $maxBaseLength = max(1, 255 - strlen($suffix));

        return mb_substr($email, 0, $maxBaseLength, 'UTF-8').$suffix;
    }
}
