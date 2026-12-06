<?php

namespace App\Services;

use App\Auth\AuthenticatedUser;
use App\Exceptions\ApiException;
use App\Models\Configuration;
use App\Support\DateHelper;
use App\Support\ErrorCodes;
use App\Support\ImageUploadHelper;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

class ConfigurationService
{
    private const ALLOWED_DATE_FORMATS = [
        'YYYY-MM-DD',
        'DD/MM/YYYY',
        'MM/DD/YYYY',
        'MMM D, YYYY',
    ];

    /**
     * @var array<string, array{min: int, max: int}>
     */
    private const NUMERIC_BOUNDS = [
        'general.default_page_size' => ['min' => 5, 'max' => 100],
        'security.password_min_length' => ['min' => 8, 'max' => 72],
        'security.login_rate_limit' => ['min' => 3, 'max' => 100],
        'security.access_token_ttl' => ['min' => 60, 'max' => 86400],
        'security.refresh_token_ttl' => ['min' => 300, 'max' => 2592000],
        'reports.max_days' => ['min' => 1, 'max' => 365],
        'reports.max_rows' => ['min' => 100, 'max' => 500000],
    ];

    public function __construct(
        private readonly AuditService $auditService,
    ) {}

    public function getValue(string $key, ?string $default = null): ?string
    {
        try {
            $value = Configuration::query()->where('key', $key)->value('value');
            if ($value === null || $value === '') {
                return $default;
            }

            return (string) $value;
        } catch (\Throwable) {
            return $default;
        }
    }

    public function getInt(string $key, int $default): int
    {
        $raw = $this->getValue($key);
        if ($raw === null || ! is_numeric($raw)) {
            return $default;
        }

        return (int) $raw;
    }

    public function getBool(string $key, bool $default): bool
    {
        $raw = $this->getValue($key);
        if ($raw === 'true') {
            return true;
        }
        if ($raw === 'false') {
            return false;
        }

        return $default;
    }

    /**
     * @return array<string, ?string>
     */
    public function getPublic(): array
    {
        $rows = Configuration::query()
            ->where('is_public', true)
            ->orderBy('key')
            ->get(['key', 'value']);

        $result = [
            'siteTitle' => 'Project Base',
            'siteSubtitle' => 'Admin Console',
            'siteIcon' => '/favicon.ico',
            'siteLogo' => null,
            'siteLoginImage' => '/login-bg.jpg',
            'generalTimezone' => 'UTC',
            'generalDateFormat' => 'YYYY-MM-DD',
            'generalDefaultPageSize' => '20',
            'systemMaintenanceMode' => 'false',
            'securityPasswordMinLength' => '10',
            'legalTermsOfService' => null,
            'legalPrivacyPolicy' => null,
        ];

        foreach ($rows as $row) {
            $result[$this->toCamelKey((string) $row->key)] = $row->value !== null ? (string) $row->value : null;
        }

        return $result;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function findAll(?string $group = null): array
    {
        $query = Configuration::query()
            ->orderBy('group')
            ->orderBy('key');

        if ($group !== null && trim($group) !== '') {
            $query->where('group', trim($group));
        }

        return $query->get()->map(fn (Configuration $cfg): array => [
            'id' => $cfg->id,
            'key' => $cfg->key,
            'value' => $cfg->value,
            'valueType' => $cfg->value_type,
            'group' => $cfg->group,
            'description' => $cfg->description,
            'isPublic' => (bool) $cfg->is_public,
            'updatedBy' => $cfg->updated_by,
            'createdAt' => DateHelper::toIso($cfg->created_at),
            'updatedAt' => DateHelper::toIso($cfg->updated_at),
        ])->values()->all();
    }

    /**
     * @param  list<array{key: string, value: ?string}>  $entries
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return list<array<string, mixed>>
     */
    public function update(array $entries, AuthenticatedUser $actor, array $meta): array
    {
        $existing = Configuration::query()->get()->keyBy('key');

        $details = [];
        $normalizedEntries = [];

        foreach (array_values($entries) as $idx => $entry) {
            $key = (string) ($entry['key'] ?? '');
            /** @var Configuration|null $target */
            $target = $existing->get($key);
            if ($target === null) {
                $details[] = [
                    'field' => "entries.{$idx}.key",
                    'message' => "Unknown configuration key: {$key}",
                ];
                continue;
            }

            $rawValue = $entry['value'] ?? null;
            $normalized = ($rawValue === null || trim((string) $rawValue) === '')
                ? null
                : trim((string) $rawValue);

            if ($normalized !== null) {
                $error = $this->validateValueByType($key, (string) $target->value_type, $normalized);
                if ($error !== null) {
                    $details[] = [
                        'field' => "entries.{$idx}.value",
                        'message' => $error,
                    ];
                    continue;
                }
            }

            $normalizedEntries[] = [
                'model' => $target,
                'key' => $key,
                'before' => $target->value,
                'after' => $normalized,
            ];
        }

        if ($details !== []) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: $details,
            );
        }

        DB::transaction(function () use ($normalizedEntries, $actor, $meta): void {
            $beforeDiff = [];
            $afterDiff = [];

            foreach ($normalizedEntries as $item) {
                /** @var Configuration $model */
                $model = $item['model'];
                $beforeDiff[$item['key']] = $item['before'];
                $afterDiff[$item['key']] = $item['after'];

                $model->update([
                    'value' => $item['after'],
                    'updated_by' => $actor->id,
                ]);
            }

            $this->auditService->record([
                'actorId' => $actor->id,
                'action' => 'CONFIGURATION_UPDATED',
                'resourceType' => 'configuration',
                'resourceId' => null,
                'changes' => [
                    'before' => $beforeDiff,
                    'after' => $afterDiff,
                ],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });

        return $this->findAll();
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return list<array<string, mixed>>
     */
    public function uploadLogo(UploadedFile $file, AuthenticatedUser $actor, array $meta): array
    {
        $filename = ImageUploadHelper::saveUploadedImage($file, 'branding', 'logo', 512, 512, 'inside');

        return $this->update(
            [['key' => 'site.logo', 'value' => '/configuration/assets/'.$filename]],
            $actor,
            $meta,
        );
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return list<array<string, mixed>>
     */
    public function uploadIcon(UploadedFile $file, AuthenticatedUser $actor, array $meta): array
    {
        $filename = ImageUploadHelper::saveUploadedImage($file, 'branding', 'icon', 64, 64, 'cover');

        return $this->update(
            [['key' => 'site.icon', 'value' => '/configuration/assets/'.$filename]],
            $actor,
            $meta,
        );
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return list<array<string, mixed>>
     */
    public function uploadLoginImage(UploadedFile $file, AuthenticatedUser $actor, array $meta): array
    {
        $filename = ImageUploadHelper::saveUploadedImage($file, 'branding', 'login', 1200, 1200, 'inside');

        return $this->update(
            [['key' => 'site.login_image', 'value' => '/configuration/assets/'.$filename]],
            $actor,
            $meta,
        );
    }

    /**
     * @return array{filePath: string, contentType: string}
     */
    public function resolveAsset(string $filename): array
    {
        return ImageUploadHelper::resolveUploadedImage($filename, 'branding');
    }

    private function toCamelKey(string $key): string
    {
        return (string) preg_replace_callback(
            '/[._-]([a-zA-Z0-9])/',
            static fn (array $matches): string => strtoupper($matches[1]),
            $key,
        );
    }

    private function validateValueByType(string $key, string $valueType, string $value): ?string
    {
        return match ($valueType) {
            'url' => $this->isSafeUrlOrPath($value)
                ? null
                : 'Must be a valid http(s) URL or relative path starting with "/"',
            'boolean' => in_array($value, ['true', 'false'], true)
                ? null
                : 'Must be "true" or "false"',
            'number' => $this->validateNumericValue($key, $value),
            'json' => $this->isValidJson($value)
                ? null
                : 'Must be valid JSON',
            default => $this->validateStringValue($key, $value),
        };
    }

    private function validateNumericValue(string $key, string $value): ?string
    {
        if (! is_numeric($value) || ! is_finite((float) $value)) {
            return 'Must be a valid finite number';
        }

        if (isset(self::NUMERIC_BOUNDS[$key])) {
            $bounds = self::NUMERIC_BOUNDS[$key];
            if ((string) (int) $value !== $value && floor((float) $value) !== (float) $value) {
                return 'Must be an integer';
            }
            $num = (int) $value;
            if ($num < $bounds['min'] || $num > $bounds['max']) {
                return "Must be between {$bounds['min']} and {$bounds['max']}";
            }
        }

        return null;
    }

    private function validateStringValue(string $key, string $value): ?string
    {
        if ($key === 'general.timezone' && ! DateHelper::isValidTimeZone($value)) {
            return 'Must be a valid IANA timezone (e.g. UTC, America/New_York)';
        }
        if ($key === 'general.date_format' && ! in_array($value, self::ALLOWED_DATE_FORMATS, true)) {
            return 'Must be one of: '.implode(', ', self::ALLOWED_DATE_FORMATS);
        }

        return null;
    }

    private function isSafeUrlOrPath(string $raw): bool
    {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return true;
        }
        if (str_starts_with($trimmed, '/') && ! str_starts_with($trimmed, '//')) {
            return true;
        }

        $parsed = parse_url($trimmed);
        if (! is_array($parsed) || ! isset($parsed['scheme'])) {
            return false;
        }

        $scheme = strtolower($parsed['scheme']);

        return in_array($scheme, ['http', 'https'], true);
    }

    private function isValidJson(string $raw): bool
    {
        json_decode($raw);

        return json_last_error() === JSON_ERROR_NONE;
    }
}
