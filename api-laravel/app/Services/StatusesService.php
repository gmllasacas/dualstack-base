<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Support\ErrorCodes;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class StatusesService
{
    /**
     * Canonical status catalog used when DB table has not yet been migrated (Phase 2.1 pre-migration).
     *
     * @var array<int, array{id: string, entityType: string, code: string, label: string, description: ?string, sortOrder: int, isDefault: bool}>
     */
    private const CANONICAL_STATUSES = [
        ['id' => '01900000-0000-7000-8000-000000000101', 'entityType' => 'client', 'code' => 'active', 'label' => 'Active', 'description' => null, 'sortOrder' => 1, 'isDefault' => true],
        ['id' => '01900000-0000-7000-8000-000000000102', 'entityType' => 'client', 'code' => 'inactive', 'label' => 'Inactive', 'description' => null, 'sortOrder' => 2, 'isDefault' => false],
        ['id' => '01900000-0000-7000-8000-000000000201', 'entityType' => 'report_export', 'code' => 'pending', 'label' => 'Pending', 'description' => null, 'sortOrder' => 1, 'isDefault' => true],
        ['id' => '01900000-0000-7000-8000-000000000202', 'entityType' => 'report_export', 'code' => 'processing', 'label' => 'Processing', 'description' => null, 'sortOrder' => 2, 'isDefault' => false],
        ['id' => '01900000-0000-7000-8000-000000000203', 'entityType' => 'report_export', 'code' => 'completed', 'label' => 'Completed', 'description' => null, 'sortOrder' => 3, 'isDefault' => false],
        ['id' => '01900000-0000-7000-8000-000000000204', 'entityType' => 'report_export', 'code' => 'failed', 'label' => 'Failed', 'description' => null, 'sortOrder' => 4, 'isDefault' => false],
        ['id' => '01900000-0000-7000-8000-000000000301', 'entityType' => 'user', 'code' => 'active', 'label' => 'Active', 'description' => null, 'sortOrder' => 1, 'isDefault' => true],
        ['id' => '01900000-0000-7000-8000-000000000302', 'entityType' => 'user', 'code' => 'inactive', 'label' => 'Inactive', 'description' => null, 'sortOrder' => 2, 'isDefault' => false],
        ['id' => '01900000-0000-7000-8000-000000000303', 'entityType' => 'user', 'code' => 'suspended', 'label' => 'Suspended', 'description' => null, 'sortOrder' => 3, 'isDefault' => false],
    ];

    /**
     * @return array<int, array{id: string, entityType: string, code: string, label: string, description: ?string, sortOrder: int, isDefault: bool}>
     */
    public function findAll(?string $entityType = null): array
    {
        if (! Schema::hasTable('statuses')) {
            return $this->formatFallback($entityType);
        }

        $query = DB::table('statuses')
            ->select(['id', 'entity_type', 'code', 'label', 'description', 'sort_order', 'is_default'])
            ->orderBy('entity_type')
            ->orderBy('sort_order');

        if ($entityType !== null && $entityType !== '') {
            $query->where('entity_type', $entityType);
        }

        return $query->get()
            ->map(function (object $row): array {
                $i18nKey = "api.statuses.{$row->entity_type}.{$row->code}";
                $translated = __($i18nKey);

                return [
                    'id' => (string) $row->id,
                    'entityType' => (string) $row->entity_type,
                    'code' => (string) $row->code,
                    'label' => $translated === $i18nKey ? (string) $row->label : (string) $translated,
                    'description' => $row->description !== null ? (string) $row->description : null,
                    'sortOrder' => (int) $row->sort_order,
                    'isDefault' => (bool) $row->is_default,
                ];
            })
            ->all();
    }

    /**
     * Resolves a canonical status row ID and code for the given entityType (or default when code omitted).
     *
     * @return array{id: string, code: string}
     */
    public function resolveStatusId(string $entityType, ?string $code = null): array
    {
        $query = DB::table('statuses')
            ->select(['id', 'code'])
            ->where('entity_type', $entityType);

        if ($code !== null && $code !== '') {
            $query->where('code', $code);
        } else {
            $query->orderByDesc('is_default')->orderBy('sort_order');
        }

        $row = $query->first();
        if ($row === null) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [[
                    'field' => 'status',
                    'message' => __('api.validation.invalidStatusCode'),
                ]],
            );
        }

        return [
            'id' => (string) $row->id,
            'code' => (string) $row->code,
        ];
    }

    /**
     * @return array<int, array{id: string, entityType: string, code: string, label: string, description: ?string, sortOrder: int, isDefault: bool}>
     */
    private function formatFallback(?string $entityType): array
    {
        $items = [];
        foreach (self::CANONICAL_STATUSES as $status) {
            if ($entityType !== null && $entityType !== '' && $status['entityType'] !== $entityType) {
                continue;
            }
            $i18nKey = "api.statuses.{$status['entityType']}.{$status['code']}";
            $translated = __($i18nKey);
            $status['label'] = $translated === $i18nKey ? $status['label'] : (string) $translated;
            $items[] = $status;
        }

        return $items;
    }
}
