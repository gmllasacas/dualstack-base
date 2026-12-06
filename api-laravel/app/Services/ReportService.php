<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Jobs\GenerateReportExportJob;
use App\Models\ReportExport;
use App\Support\AuthenticatedUser;
use App\Support\DateHelper;
use App\Support\ErrorCodes;
use App\Support\UuidHelper;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class ReportService
{
    public const EXPORT_TYPES = ['users_summary', 'audit_logs'];

    public const EXPORT_FORMATS = ['csv', 'xlsx', 'pdf'];

    private const DEFAULT_SUMMARY_DAYS = 30;

    private const EXPORT_CHUNK_SIZE = 500;

    public function __construct(
        private readonly StatusesService $statusesService,
        private readonly AuditService $auditService,
        private readonly ?ConfigurationService $configurationService = null,
    ) {}

    /**
     * @param  array<string, mixed>  $query
     * @return array<string, mixed>
     */
    public function getSummary(array $query): array
    {
        ['fromDate' => $fromDate, 'toDate' => $toDate] = $this->resolveValidatedRange(
            isset($query['from']) ? (string) $query['from'] : null,
            isset($query['to']) ? (string) $query['to'] : null,
            defaultToTrailingWindow: true,
        );

        $statusRows = DB::table('users as u')
            ->join('statuses as s', 's.id', '=', 'u.status_id')
            ->whereNull('u.deleted_at')
            ->groupBy('s.code')
            ->selectRaw('s.code as code, COUNT(u.id) as total')
            ->get();

        $userCounts = ['total' => 0, 'active' => 0, 'inactive' => 0, 'suspended' => 0];
        foreach ($statusRows as $row) {
            $count = (int) $row->total;
            $userCounts['total'] += $count;
            $code = (string) $row->code;
            if (array_key_exists($code, $userCounts)) {
                $userCounts[$code] = $count;
            }
        }

        $byActionRows = DB::table('audit_logs as al')
            ->where('al.created_at', '>=', $fromDate)
            ->where('al.created_at', '<=', $toDate)
            ->groupBy('al.action')
            ->orderByRaw('COUNT(al.id) DESC')
            ->orderBy('al.action')
            ->selectRaw('al.action as action, COUNT(al.id) as total')
            ->get();

        $dayExpr = $this->dayGroupExpression('al.created_at');
        $byDayRows = DB::table('audit_logs as al')
            ->where('al.created_at', '>=', $fromDate)
            ->where('al.created_at', '<=', $toDate)
            ->groupByRaw($dayExpr)
            ->orderByRaw("{$dayExpr} ASC")
            ->selectRaw("{$dayExpr} as date, COUNT(al.id) as total")
            ->get();

        $byAction = $byActionRows->map(static fn (object $row): array => [
            'action' => (string) $row->action,
            'count' => (int) $row->total,
        ])->all();

        $byDay = $byDayRows->map(static fn (object $row): array => [
            'date' => (string) $row->date,
            'count' => (int) $row->total,
        ])->all();

        $totalEvents = array_sum(array_column($byAction, 'count'));

        return [
            'range' => [
                'from' => DateHelper::toIsoString($fromDate),
                'to' => DateHelper::toIsoString($toDate),
            ],
            'users' => $userCounts,
            'audit' => [
                'totalEvents' => $totalEvents,
                'byAction' => $byAction,
                'byDay' => $byDay,
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array{items: list<array<string, mixed>>, page: int, limit: int, total: int}
     */
    public function listExports(array $filters, AuthenticatedUser $actor): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        $limit = min(100, max(1, (int) ($filters['limit'] ?? 20)));
        $sortOrder = ($filters['sortOrder'] ?? 'desc') === 'asc' ? 'asc' : 'desc';

        $query = $this->baseExportQuery()->where('re.requested_by', $actor->id);

        if (! empty($filters['type'])) {
            $query->where('re.type', (string) $filters['type']);
        }
        if (! empty($filters['status'])) {
            $query->where('s.code', trim((string) $filters['status']));
        }

        $total = (clone $query)->count('re.id');
        $rows = $query
            ->orderBy('re.created_at', $sortOrder)
            ->orderBy('re.id', 'asc')
            ->offset(($page - 1) * $limit)
            ->limit($limit)
            ->get();

        return [
            'items' => $rows->map(fn (object $row): array => $this->mapExportRow($row))->all(),
            'page' => $page,
            'limit' => $limit,
            'total' => $total,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function findOneExport(string $id, AuthenticatedUser $actor): array
    {
        return $this->mapExportRow($this->findRawExportForUser($id, $actor->id));
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array<string, mixed>
     */
    public function createExport(array $data, AuthenticatedUser $actor, array $meta): array
    {
        $type = (string) $data['type'];
        $format = (string) $data['format'];
        $requiredPermission = $type === 'users_summary' ? 'users:read' : 'audit:read';

        if (! $actor->hasPermission($requiredPermission)) {
            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.forbidden'),
            );
        }

        /** @var array<string, mixed> $filters */
        $filters = is_array($data['filters'] ?? null) ? $data['filters'] : [];
        if (! empty($filters['from']) || ! empty($filters['to'])) {
            $this->resolveValidatedRange(
                isset($filters['from']) ? (string) $filters['from'] : null,
                isset($filters['to']) ? (string) $filters['to'] : null,
                defaultToTrailingWindow: false,
            );
        }

        $pendingStatus = $this->statusesService->resolveStatusId('report_export', 'pending');

        $exportId = DB::transaction(function () use ($type, $format, $filters, $pendingStatus, $actor, $meta): string {
            $export = ReportExport::query()->create([
                'type' => $type,
                'format' => $format,
                'filters' => $filters !== [] ? $filters : null,
                'status_id' => $pendingStatus['id'],
                'file_path' => null,
                'file_name' => null,
                'error_message' => null,
                'requested_by' => $actor->id,
                'completed_at' => null,
            ]);

            $this->auditService->record([
                'actorId' => $actor->id,
                'action' => 'REPORT_EXPORT_REQUESTED',
                'resourceType' => 'report_export',
                'resourceId' => $export->id,
                'changes' => [
                    'after' => [
                        'id' => $export->id,
                        'type' => $type,
                        'format' => $format,
                        'filters' => $filters !== [] ? $filters : null,
                        'status' => $pendingStatus['code'],
                    ],
                ],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);

            return $export->id;
        });

        GenerateReportExportJob::dispatch($exportId);

        return $this->findOneExport($exportId, $actor);
    }

    /**
     * Verifies ownership, completion state, canonical export-root containment,
     * logs download audit event, and returns download metadata.
     *
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array{fullPath: string, fileName: string, contentType: string}
     */
    public function prepareDownload(string $id, AuthenticatedUser $actor, array $meta): array
    {
        $row = $this->findRawExportForUser($id, $actor->id);

        if ($row->status !== 'completed' || empty($row->file_path) || empty($row->file_name)) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.exportNotCompleted'),
            );
        }

        $configuredRoot = $this->resolveExportRoot();
        $exportRoot = realpath($configuredRoot);
        if ($exportRoot === false) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.exportFileMissing'),
            );
        }

        $candidate = $exportRoot.DIRECTORY_SEPARATOR.ltrim((string) $row->file_path, '\\/');
        $resolvedFile = realpath($candidate);
        if ($resolvedFile === false) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.exportFileMissing'),
            );
        }

        $normalizedRoot = rtrim($exportRoot, '\\/').DIRECTORY_SEPARATOR;
        if (! str_starts_with($resolvedFile, $normalizedRoot)) {
            throw new ApiException(
                errorCode: ErrorCodes::FORBIDDEN,
                statusCode: 403,
                message: __('api.errors.forbidden'),
            );
        }

        if (! is_file($resolvedFile)) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.exportFileMissing'),
            );
        }

        $this->auditService->record([
            'actorId' => $actor->id,
            'action' => 'REPORT_EXPORT_DOWNLOADED',
            'resourceType' => 'report_export',
            'resourceId' => (string) $row->id,
            'metadata' => [
                'format' => (string) $row->format,
                'fileName' => (string) $row->file_name,
            ],
            'ipAddress' => $meta['ipAddress'],
            'userAgent' => $meta['userAgent'],
            'requestId' => $meta['requestId'],
        ]);

        $safeFileName = str_replace(['"', "\r", "\n"], '_', basename((string) $row->file_name));

        return [
            'fullPath' => $resolvedFile,
            'fileName' => $safeFileName,
            'contentType' => $this->contentTypeForFormat((string) $row->format),
        ];
    }

    /**
     * @return array{id: string, type: string, format: string, filters: array<string, mixed>|null}|null
     */
    public function findExportForProcessing(string $id): ?array
    {
        $row = DB::table('report_exports')
            ->select(['id', 'type', 'format', 'filters'])
            ->where('id', $id)
            ->first();

        if ($row === null) {
            return null;
        }

        return [
            'id' => (string) $row->id,
            'type' => (string) $row->type,
            'format' => (string) $row->format,
            'filters' => $this->decodeJson($row->filters),
        ];
    }

    public function markExportProcessing(string $id): void
    {
        $status = $this->statusesService->resolveStatusId('report_export', 'processing');
        DB::table('report_exports')
            ->where('id', $id)
            ->update([
                'status_id' => $status['id'],
                'updated_at' => CarbonImmutable::now('UTC'),
            ]);
    }

    public function markExportCompleted(string $id, string $filePath, string $fileName): void
    {
        $status = $this->statusesService->resolveStatusId('report_export', 'completed');
        $now = CarbonImmutable::now('UTC');
        DB::table('report_exports')
            ->where('id', $id)
            ->update([
                'status_id' => $status['id'],
                'file_path' => $filePath,
                'file_name' => $fileName,
                'error_message' => null,
                'completed_at' => $now,
                'updated_at' => $now,
            ]);
    }

    public function markExportFailed(string $id, string $errorMessage): void
    {
        $status = $this->statusesService->resolveStatusId('report_export', 'failed');
        DB::table('report_exports')
            ->where('id', $id)
            ->update([
                'status_id' => $status['id'],
                'error_message' => substr($errorMessage, 0, 1000),
                'updated_at' => CarbonImmutable::now('UTC'),
            ]);
    }

    /**
     * Streams chunked keyset-paginated rows up to REPORT_MAX_ROWS.
     *
     * @param  array<string, mixed>|null  $filters
     * @return \Generator<int, list<list<string>>>
     */
    public function streamRowsForExport(string $type, ?array $filters): \Generator
    {
        $maxRows = max(1, $this->configurationService?->getInt('reports.max_rows', 50000) ?? 50000);
        $fetched = 0;
        $cursorId = null;

        while ($fetched < $maxRows) {
            $limit = min(self::EXPORT_CHUNK_SIZE, $maxRows - $fetched);
            $batch = $type === 'users_summary'
                ? $this->fetchUsersBatch($filters, $cursorId, $limit)
                : $this->fetchAuditBatch($filters, $cursorId, $limit);

            if ($batch['rows'] === []) {
                break;
            }

            $fetched += count($batch['rows']);
            $cursorId = $batch['nextCursor'];

            yield $batch['rows'];

            if (count($batch['rows']) < $limit) {
                break;
            }
        }
    }

    public function resolveExportRoot(): string
    {
        $path = (string) config('contract.storage_export_path', storage_path('app/private/exports'));
        if (! str_starts_with($path, '/') && preg_match('/^[A-Za-z]:[\\\\\/]/', $path) !== 1) {
            $path = base_path($path);
        }

        return $path;
    }

    /**
     * @return array{fromDate: CarbonImmutable, toDate: CarbonImmutable}
     */
    public function resolveValidatedRange(?string $from, ?string $to, bool $defaultToTrailingWindow): array
    {
        $maxDays = max(1, $this->configurationService?->getInt('reports.max_days', 90) ?? 90);
        $timezone = $this->configurationService?->getValue('general.timezone', 'UTC') ?? 'UTC';
        $fallbackDays = min(self::DEFAULT_SUMMARY_DAYS, $maxDays);

        if ($from === null && $to === null && $defaultToTrailingWindow) {
            $toDate = CarbonImmutable::now('UTC');
            $fromDate = $toDate->subDays($fallbackDays);
        } else {
            $toDate = $to !== null && trim($to) !== ''
                ? DateHelper::parseBoundary($to, 'end', $timezone)
                : CarbonImmutable::now('UTC');
            $fromDate = $from !== null && trim($from) !== ''
                ? DateHelper::parseBoundary($from, 'start', $timezone)
                : $toDate->subDays($fallbackDays);
        }

        if ($fromDate->greaterThan($toDate)) {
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

        $diffDays = ($toDate->getTimestamp() - $fromDate->getTimestamp()) / 86400;
        if ($diffDays > $maxDays) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [[
                    'field' => 'to',
                    'message' => __('api.validation.reportMaxDaysExceeded', ['maxDays' => $maxDays]),
                ]],
            );
        }

        return [
            'fromDate' => $fromDate,
            'toDate' => $toDate,
        ];
    }

    /**
     * @param  array<string, mixed>|null  $filters
     * @return array{rows: list<list<string>>, nextCursor: ?string}
     */
    private function fetchUsersBatch(?array $filters, ?string $cursorId, int $limit): array
    {
        $query = DB::table('users as u')
            ->join('statuses as s', 's.id', '=', 'u.status_id')
            ->select([
                'u.id',
                'u.email',
                'u.first_name',
                'u.last_name',
                's.code as status',
                'u.last_login_at',
                'u.created_at',
            ])
            ->whereNull('u.deleted_at');

        if ($cursorId !== null) {
            $query->where('u.id', '<', $cursorId);
        }
        if (! empty($filters['status'])) {
            $query->where('s.code', trim((string) $filters['status']));
        }
        if (! empty($filters['from'])) {
            $query->where('u.created_at', '>=', DateHelper::parseBoundary((string) $filters['from'], 'start'));
        }
        if (! empty($filters['to'])) {
            $query->where('u.created_at', '<=', DateHelper::parseBoundary((string) $filters['to'], 'end'));
        }

        $rows = $query->orderByDesc('u.id')->limit($limit)->get();
        if ($rows->isEmpty()) {
            return ['rows' => [], 'nextCursor' => null];
        }

        $userIds = $rows->pluck('id')->map(fn ($v) => (string) $v)->all();
        $roleRows = DB::table('user_roles as ur')
            ->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->select(['ur.user_id', 'r.name'])
            ->whereIn('ur.user_id', $userIds)
            ->orderBy('r.name')
            ->get();

        $rolesByUser = [];
        foreach ($roleRows as $roleRow) {
            $rolesByUser[(string) $roleRow->user_id][] = (string) $roleRow->name;
        }

        $formatted = [];
        foreach ($rows as $row) {
            $id = (string) $row->id;
            $formatted[] = [
                $id,
                (string) $row->email,
                (string) $row->first_name,
                (string) $row->last_name,
                (string) $row->status,
                implode(', ', $rolesByUser[$id] ?? []),
                DateHelper::toIsoString($row->last_login_at) ?? '',
                DateHelper::toIsoString($row->created_at) ?? '',
            ];
        }

        return [
            'rows' => $formatted,
            'nextCursor' => (string) $rows->last()->id,
        ];
    }

    /**
     * @param  array<string, mixed>|null  $filters
     * @return array{rows: list<list<string>>, nextCursor: ?string}
     */
    private function fetchAuditBatch(?array $filters, ?string $cursorId, int $limit): array
    {
        $query = DB::table('audit_logs as al')
            ->leftJoin('users as u', function ($join): void {
                $join->on('u.id', '=', 'al.actor_id')
                    ->whereNull('u.deleted_at');
            })
            ->select([
                'al.id',
                'al.action',
                'al.resource_type',
                'al.resource_id',
                'u.email as actor_email',
                'al.ip_address',
                'al.request_id',
                'al.created_at',
            ]);

        if ($cursorId !== null) {
            $query->where('al.id', '<', $cursorId);
        }
        if (! empty($filters['actorId'])) {
            $query->where('al.actor_id', (string) $filters['actorId']);
        }
        if (! empty($filters['action'])) {
            $query->where('al.action', trim((string) $filters['action']));
        }
        if (! empty($filters['resourceType'])) {
            $query->where('al.resource_type', trim((string) $filters['resourceType']));
        }
        if (! empty($filters['from'])) {
            $query->where('al.created_at', '>=', DateHelper::parseBoundary((string) $filters['from'], 'start'));
        }
        if (! empty($filters['to'])) {
            $query->where('al.created_at', '<=', DateHelper::parseBoundary((string) $filters['to'], 'end'));
        }

        $rows = $query->orderByDesc('al.id')->limit($limit)->get();
        if ($rows->isEmpty()) {
            return ['rows' => [], 'nextCursor' => null];
        }

        $formatted = $rows->map(static fn (object $row): array => [
            (string) $row->id,
            (string) $row->action,
            (string) $row->resource_type,
            (string) ($row->resource_id ?? ''),
            (string) ($row->actor_email ?? ''),
            (string) ($row->ip_address ?? ''),
            (string) ($row->request_id ?? ''),
            DateHelper::toIsoString($row->created_at) ?? '',
        ])->all();

        return [
            'rows' => $formatted,
            'nextCursor' => (string) $rows->last()->id,
        ];
    }

    private function baseExportQuery(): Builder
    {
        return DB::table('report_exports as re')
            ->join('statuses as s', 's.id', '=', 're.status_id')
            ->select([
                're.id',
                're.type',
                're.format',
                're.filters',
                's.code as status',
                're.file_path',
                're.file_name',
                're.error_message',
                're.requested_by',
                're.completed_at',
                're.created_at',
                're.updated_at',
            ]);
    }

    private function findRawExportForUser(string $id, string $userId): object
    {
        $uuid = UuidHelper::requireValid($id);
        $row = $this->baseExportQuery()
            ->where('re.id', $uuid)
            ->where('re.requested_by', $userId)
            ->first();

        if ($row === null) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.exportNotFound'),
            );
        }

        return $row;
    }

    /**
     * @return array<string, mixed>
     */
    private function mapExportRow(object $row): array
    {
        return [
            'id' => (string) $row->id,
            'type' => (string) $row->type,
            'format' => (string) $row->format,
            'filters' => $this->decodeJson($row->filters),
            'status' => (string) $row->status,
            'fileName' => $row->file_name !== null ? (string) $row->file_name : null,
            'errorMessage' => $row->error_message !== null ? (string) $row->error_message : null,
            'requestedBy' => (string) $row->requested_by,
            'completedAt' => DateHelper::toIsoString($row->completed_at),
            'createdAt' => DateHelper::toIsoString($row->created_at),
            'updatedAt' => DateHelper::toIsoString($row->updated_at),
        ];
    }

    private function dayGroupExpression(string $column): string
    {
        return match (DB::connection()->getDriverName()) {
            'pgsql' => "TO_CHAR({$column} AT TIME ZONE 'UTC', 'YYYY-MM-DD')",
            'sqlite' => "strftime('%Y-%m-%d', {$column})",
            default => "DATE_FORMAT({$column}, '%Y-%m-%d')",
        };
    }

    private function contentTypeForFormat(string $format): string
    {
        return match ($format) {
            'csv' => 'text/csv; charset=utf-8',
            'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            default => 'application/pdf',
        };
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
