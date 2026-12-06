<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Support\DateHelper;
use App\Support\ErrorCodes;
use App\Support\SearchHelper;
use App\Support\UuidHelper;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class AuditService
{
    private const SENSITIVE_KEY_PATTERN = '/^(password|passwordhash|password_hash|currentpassword|current_password|newpassword|new_password|accesstoken|access_token|refreshtoken|refresh_token|secret|jwt_secret)$/i';

    public static function redactValue(mixed $value): mixed
    {
        if ($value instanceof \DateTimeInterface) {
            return DateHelper::toIsoString($value);
        }

        if (! is_array($value)) {
            return $value;
        }

        $sanitized = [];
        foreach ($value as $key => $entry) {
            if (is_string($key) && preg_match(self::SENSITIVE_KEY_PATTERN, $key) === 1) {
                $sanitized[$key] = '[REDACTED]';
            } else {
                $sanitized[$key] = self::redactValue($entry);
            }
        }

        return $sanitized;
    }

    /**
     * Appends an audit log record with recursive sensitive-field redaction.
     *
     * @param  array{
     *     actorId?: ?string,
     *     action: string,
     *     resourceType: string,
     *     resourceId?: ?string,
     *     changes?: array<string, mixed>|null,
     *     metadata?: array<string, mixed>|null,
     *     ipAddress?: ?string,
     *     userAgent?: ?string,
     *     requestId?: ?string
     * }  $input
     */
    public function record(array $input): string
    {
        $changes = isset($input['changes']) ? self::redactValue($input['changes']) : null;
        $metadata = isset($input['metadata']) ? self::redactValue($input['metadata']) : null;
        $ipAddress = isset($input['ipAddress']) && is_string($input['ipAddress'])
            ? substr($input['ipAddress'], 0, 45)
            : null;
        $userAgent = isset($input['userAgent']) && is_string($input['userAgent'])
            ? substr($input['userAgent'], 0, 512)
            : null;

        $log = AuditLog::query()->create([
            'actor_id' => $input['actorId'] ?? null,
            'action' => $input['action'],
            'resource_type' => $input['resourceType'],
            'resource_id' => $input['resourceId'] ?? null,
            'changes' => is_array($changes) ? $changes : null,
            'metadata' => is_array($metadata) ? $metadata : null,
            'ip_address' => $ipAddress,
            'user_agent' => $userAgent,
            'request_id' => $input['requestId'] ?? null,
        ]);

        return $log->id;
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array{items: list<array<string, mixed>>, page: int, limit: int, total: int}
     */
    public function findAll(array $filters): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        $limit = min(100, max(1, (int) ($filters['limit'] ?? 20)));
        $sortOrder = ($filters['sortOrder'] ?? 'desc') === 'asc' ? 'asc' : 'desc';

        $timezone = 'UTC';
        if ((isset($filters['from']) && is_string($filters['from']) && trim($filters['from']) !== '') ||
            (isset($filters['to']) && is_string($filters['to']) && trim($filters['to']) !== '')) {
            try {
                $configured = DB::table('configurations')->where('key', 'general.timezone')->value('value');
                if (is_string($configured) && trim($configured) !== '') {
                    $timezone = trim($configured);
                }
            } catch (\Throwable) {
                $timezone = 'UTC';
            }
        }

        $fromDate = isset($filters['from']) && is_string($filters['from']) && trim($filters['from']) !== ''
            ? DateHelper::parseBoundary($filters['from'], 'start', $timezone)
            : null;
        $toDate = isset($filters['to']) && is_string($filters['to']) && trim($filters['to']) !== ''
            ? DateHelper::parseBoundary($filters['to'], 'end', $timezone)
            : null;

        if ($fromDate !== null && $toDate !== null && $fromDate->greaterThan($toDate)) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [[
                    'field' => 'to',
                    'message' => __('api.validation.invalidDateRange'),
                ]],
            );
        }

        $query = $this->baseQuery();

        if (! empty($filters['actorId'])) {
            $query->where('al.actor_id', (string) $filters['actorId']);
        }
        if (! empty($filters['action'])) {
            $query->where('al.action', trim((string) $filters['action']));
        }
        if (! empty($filters['resourceType'])) {
            $query->where('al.resource_type', trim((string) $filters['resourceType']));
        }
        if (! empty($filters['resourceId'])) {
            $query->where('al.resource_id', trim((string) $filters['resourceId']));
        }
        if ($fromDate !== null) {
            $query->where('al.created_at', '>=', $fromDate);
        }
        if ($toDate !== null) {
            $query->where('al.created_at', '<=', $toDate);
        }
        if (! empty($filters['search'])) {
            $pattern = SearchHelper::wrapContainsPattern(strtolower(trim((string) $filters['search'])));
            $query->where(function ($sub) use ($pattern): void {
                $sub->whereRaw("LOWER(al.action) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(al.resource_type) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(al.resource_id, '')) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(u.email, '')) LIKE ? ESCAPE '!'", [$pattern]);
            });
        }

        $total = (clone $query)->count('al.id');
        $rows = $query
            ->orderBy('al.created_at', $sortOrder)
            ->orderBy('al.id', 'asc')
            ->offset(($page - 1) * $limit)
            ->limit($limit)
            ->get();

        return [
            'items' => $rows->map(fn (object $row): array => $this->mapRow($row))->all(),
            'page' => $page,
            'limit' => $limit,
            'total' => $total,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function findOne(string $id): array
    {
        $uuid = UuidHelper::requireValid($id);
        $row = $this->baseQuery()->where('al.id', $uuid)->first();

        if ($row === null) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.auditLogNotFound'),
            );
        }

        return $this->mapRow($row);
    }

    private function baseQuery(): Builder
    {
        return DB::table('audit_logs as al')
            ->leftJoin('users as u', function ($join): void {
                $join->on('u.id', '=', 'al.actor_id')
                    ->whereNull('u.deleted_at');
            })
            ->select([
                'al.id',
                'al.actor_id',
                'al.action',
                'al.resource_type',
                'al.resource_id',
                'al.changes',
                'al.metadata',
                'al.ip_address',
                'al.user_agent',
                'al.request_id',
                'al.created_at',
                'u.id as actor_user_id',
                'u.email as actor_email',
                'u.first_name as actor_first_name',
                'u.last_name as actor_last_name',
            ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function mapRow(object $row): array
    {
        return [
            'id' => (string) $row->id,
            'actorId' => $row->actor_id !== null ? (string) $row->actor_id : null,
            'actor' => $row->actor_user_id !== null ? [
                'id' => (string) $row->actor_user_id,
                'email' => (string) $row->actor_email,
                'firstName' => (string) $row->actor_first_name,
                'lastName' => (string) $row->actor_last_name,
            ] : null,
            'action' => (string) $row->action,
            'resourceType' => (string) $row->resource_type,
            'resourceId' => $row->resource_id !== null ? (string) $row->resource_id : null,
            'changes' => $this->decodeJson($row->changes),
            'metadata' => $this->decodeJson($row->metadata),
            'ipAddress' => $row->ip_address !== null ? (string) $row->ip_address : null,
            'userAgent' => $row->user_agent !== null ? (string) $row->user_agent : null,
            'requestId' => $row->request_id !== null ? (string) $row->request_id : null,
            'createdAt' => DateHelper::toIsoString($row->created_at),
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    private function decodeJson(mixed $value): ?array
    {
        if (is_array($value)) {
            return $value;
        }
        if (is_string($value) && $value !== '') {
            $decoded = json_decode($value, true);

            return is_array($decoded) ? $decoded : null;
        }

        return null;
    }
}
