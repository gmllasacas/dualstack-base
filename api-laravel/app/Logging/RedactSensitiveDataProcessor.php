<?php

namespace App\Logging;

use Monolog\LogRecord;
use Monolog\Processor\ProcessorInterface;

final class RedactSensitiveDataProcessor implements ProcessorInterface
{
    private const SENSITIVE_KEY_PATTERN = '/^(authorization|cookie|set-cookie|x-api-key|password|passwordhash|password_hash|currentpassword|current_password|newpassword|new_password|accesstoken|access_token|refreshtoken|refresh_token|secret|jwtsecret|jwt_secret)$/i';

    public function __invoke(LogRecord $record): LogRecord
    {
        return $record->with(
            context: $this->redactArray($record->context),
            extra: $this->redactArray($record->extra),
        );
    }

    /**
     * @param  array<mixed>  $data
     * @return array<mixed>
     */
    private function redactArray(array $data): array
    {
        $result = [];

        foreach ($data as $key => $value) {
            if (is_string($key) && preg_match(self::SENSITIVE_KEY_PATTERN, $key) === 1) {
                $result[$key] = '[REDACTED]';

                continue;
            }

            if (is_array($value)) {
                $result[$key] = $this->redactArray($value);

                continue;
            }

            if (is_string($value) && preg_match('/^Bearer\s+\S+/i', $value) === 1) {
                $result[$key] = 'Bearer [REDACTED]';

                continue;
            }

            $result[$key] = $value;
        }

        return $result;
    }
}
