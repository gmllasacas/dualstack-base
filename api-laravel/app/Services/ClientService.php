<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Http\Resources\ClientResource;
use App\Models\Client;
use App\Support\AuthenticatedUser;
use App\Support\DatabaseHelper;
use App\Support\ErrorCodes;
use App\Support\RequestContext;
use App\Support\SearchHelper;
use App\Support\UuidHelper;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class ClientService
{
    private const SORT_COLUMN_MAP = [
        'createdAt' => 'c.created_at',
        'name' => 'c.name',
        'email' => 'c.email',
        'company' => 'c.company',
        'status' => 's.code',
    ];

    public function __construct(
        private readonly StatusesService $statusesService,
        private readonly AuditService $auditService,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array{items: list<array<string, mixed>>, page: int, limit: int, total: int}
     */
    public function findAll(array $filters): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        $limit = min(100, max(1, (int) ($filters['limit'] ?? 20)));
        $sortBy = self::SORT_COLUMN_MAP[(string) ($filters['sortBy'] ?? 'createdAt')] ?? 'c.created_at';
        $sortOrder = ($filters['sortOrder'] ?? 'desc') === 'asc' ? 'asc' : 'desc';

        $query = $this->baseQuery();

        if (! empty($filters['search'])) {
            $pattern = SearchHelper::wrapContainsPattern(strtolower(trim((string) $filters['search'])));
            $query->where(function ($sub) use ($pattern): void {
                $sub->whereRaw("LOWER(c.name) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(c.email) LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(c.company, '')) LIKE ? ESCAPE '!'", [$pattern]);
            });
        }

        if (! empty($filters['status'])) {
            $query->where('s.code', trim((string) $filters['status']));
        }

        $total = (clone $query)->count('c.id');
        $rows = $query
            ->orderBy($sortBy, $sortOrder)
            ->orderBy('c.id', 'asc')
            ->offset(($page - 1) * $limit)
            ->limit($limit)
            ->get();

        return [
            'items' => $rows->map(static fn (object $row): array => (new ClientResource($row))->resolve())->all(),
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
        $row = $this->baseQuery()->where('c.id', $uuid)->first();

        if ($row === null) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: __('api.errors.clientNotFound'),
            );
        }

        return (new ClientResource($row))->resolve();
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array<string, mixed>
     */
    public function create(array $data, AuthenticatedUser $actor, array $meta): array
    {
        $email = strtolower(trim((string) $data['email']));
        $this->assertUniqueEmail($email);

        $status = $this->statusesService->resolveStatusId('client', isset($data['status']) ? (string) $data['status'] : 'active');

        $name = trim((string) $data['name']);
        $phone = $this->normalizeNullableText($data['phone'] ?? null, null);
        $company = $this->normalizeNullableText($data['company'] ?? null, null);
        $notes = $this->normalizeNullableText($data['notes'] ?? null, null);

        $clientId = DatabaseHelper::runWithUniqueConflict(function () use (
            $name,
            $email,
            $phone,
            $company,
            $status,
            $notes,
            $actor,
            $meta,
        ): string {
            return DB::transaction(function () use (
                $name,
                $email,
                $phone,
                $company,
                $status,
                $notes,
                $actor,
                $meta,
            ): string {
                $client = Client::query()->create([
                    'name' => $name,
                    'email' => $email,
                    'phone' => $phone,
                    'company' => $company,
                    'status_id' => $status['id'],
                    'notes' => $notes,
                    'created_by' => $actor->id,
                ]);

                $this->auditService->record([
                    'actorId' => $actor->id,
                    'action' => 'CLIENT_CREATED',
                    'resourceType' => 'client',
                    'resourceId' => $client->id,
                    'changes' => [
                        'after' => [
                            'id' => $client->id,
                            'name' => $name,
                            'email' => $email,
                            'phone' => $phone,
                            'company' => $company,
                            'status' => $status['code'],
                            'notes' => $notes,
                        ],
                    ],
                    'ipAddress' => $meta['ipAddress'],
                    'userAgent' => $meta['userAgent'],
                    'requestId' => $meta['requestId'],
                ]);

                return $client->id;
            });
        }, 'api.errors.emailAlreadyExists');

        return $this->findOne($clientId);
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     * @return array<string, mixed>
     */
    public function update(string $id, array $data, AuthenticatedUser $actor, array $meta): array
    {
        $uuid = UuidHelper::requireValid($id);
        $before = $this->findOne($uuid);

        $nextEmail = isset($data['email']) ? strtolower(trim((string) $data['email'])) : $before['email'];
        if ($nextEmail !== $before['email']) {
            $this->assertUniqueEmail($nextEmail, $uuid);
        }

        $resolvedStatus = isset($data['status'])
            ? $this->statusesService->resolveStatusId('client', (string) $data['status'])
            : null;

        $nextName = isset($data['name']) ? trim((string) $data['name']) : $before['name'];
        $nextPhone = array_key_exists('phone', $data) ? $this->normalizeNullableText($data['phone'], $before['phone']) : $before['phone'];
        $nextCompany = array_key_exists('company', $data) ? $this->normalizeNullableText($data['company'], $before['company']) : $before['company'];
        $nextNotes = array_key_exists('notes', $data) ? $this->normalizeNullableText($data['notes'], $before['notes']) : $before['notes'];
        $nextStatus = $resolvedStatus['code'] ?? $before['status'];

        DatabaseHelper::runWithUniqueConflict(function () use (
            $uuid,
            $before,
            $nextName,
            $nextEmail,
            $nextPhone,
            $nextCompany,
            $resolvedStatus,
            $nextStatus,
            $nextNotes,
            $actor,
            $meta,
        ): void {
            DB::transaction(function () use (
                $uuid,
                $before,
                $nextName,
                $nextEmail,
                $nextPhone,
                $nextCompany,
                $resolvedStatus,
                $nextStatus,
                $nextNotes,
                $actor,
                $meta,
            ): void {
                $update = [
                    'name' => $nextName,
                    'email' => $nextEmail,
                    'phone' => $nextPhone,
                    'company' => $nextCompany,
                    'notes' => $nextNotes,
                    'updated_at' => CarbonImmutable::now('UTC'),
                ];
                if ($resolvedStatus !== null) {
                    $update['status_id'] = $resolvedStatus['id'];
                }

                DB::table('clients')
                    ->where('id', $uuid)
                    ->whereNull('deleted_at')
                    ->update($update);

                $this->auditService->record([
                    'actorId' => $actor->id,
                    'action' => 'CLIENT_UPDATED',
                    'resourceType' => 'client',
                    'resourceId' => $uuid,
                    'changes' => [
                        'before' => [
                            'name' => $before['name'],
                            'email' => $before['email'],
                            'phone' => $before['phone'],
                            'company' => $before['company'],
                            'status' => $before['status'],
                            'notes' => $before['notes'],
                        ],
                        'after' => [
                            'name' => $nextName,
                            'email' => $nextEmail,
                            'phone' => $nextPhone,
                            'company' => $nextCompany,
                            'status' => $nextStatus,
                            'notes' => $nextNotes,
                        ],
                    ],
                    'ipAddress' => $meta['ipAddress'],
                    'userAgent' => $meta['userAgent'],
                    'requestId' => $meta['requestId'],
                ]);
            });
        }, 'api.errors.emailAlreadyExists');

        return $this->findOne($uuid);
    }

    /**
     * @param  array{ipAddress: ?string, userAgent: ?string, requestId: ?string}  $meta
     */
    public function remove(string $id, AuthenticatedUser $actor, array $meta): void
    {
        $uuid = UuidHelper::requireValid($id);
        $before = $this->findOne($uuid);

        $now = CarbonImmutable::now('UTC');
        $liberatedEmail = RequestContext::archiveDeletedEmail($before['email']);

        DB::transaction(function () use ($uuid, $before, $liberatedEmail, $now, $actor, $meta): void {
            DB::table('clients')
                ->where('id', $uuid)
                ->whereNull('deleted_at')
                ->update([
                    'email' => $liberatedEmail,
                    'deleted_at' => $now,
                    'updated_at' => $now,
                ]);

            $this->auditService->record([
                'actorId' => $actor->id,
                'action' => 'CLIENT_DELETED',
                'resourceType' => 'client',
                'resourceId' => $uuid,
                'changes' => [
                    'before' => [
                        'id' => $before['id'],
                        'name' => $before['name'],
                        'email' => $before['email'],
                        'phone' => $before['phone'],
                        'company' => $before['company'],
                        'status' => $before['status'],
                        'notes' => $before['notes'],
                    ],
                ],
                'ipAddress' => $meta['ipAddress'],
                'userAgent' => $meta['userAgent'],
                'requestId' => $meta['requestId'],
            ]);
        });
    }

    private function baseQuery(): Builder
    {
        return DB::table('clients as c')
            ->join('statuses as s', 's.id', '=', 'c.status_id')
            ->leftJoin('users as u', function ($join): void {
                $join->on('u.id', '=', 'c.created_by')
                    ->whereNull('u.deleted_at');
            })
            ->select([
                'c.id',
                'c.name',
                'c.email',
                'c.phone',
                'c.company',
                's.code as status',
                'c.notes',
                'c.created_at',
                'c.updated_at',
                'u.id as creator_id',
                'u.email as creator_email',
                'u.first_name as creator_first_name',
                'u.last_name as creator_last_name',
            ])
            ->whereNull('c.deleted_at');
    }

    private function assertUniqueEmail(string $email, ?string $excludeId = null): void
    {
        $query = DB::table('clients')->where('email', $email);
        if ($excludeId !== null) {
            $query->where('id', '!=', $excludeId);
        }

        if ($query->exists()) {
            throw new ApiException(
                errorCode: ErrorCodes::CONFLICT,
                statusCode: 409,
                message: __('api.errors.emailAlreadyExists'),
            );
        }
    }

    private function normalizeNullableText(mixed $next, ?string $fallback): ?string
    {
        if ($next === null) {
            return null;
        }
        if (! is_string($next)) {
            return $fallback;
        }
        $trimmed = trim($next);

        return $trimmed !== '' ? $trimmed : null;
    }
}
