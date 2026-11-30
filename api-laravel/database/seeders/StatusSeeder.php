<?php

namespace Database\Seeders;

use App\Models\Status;
use Illuminate\Database\Seeder;

class StatusSeeder extends Seeder
{
    /**
     * @var array<int, array{entity_type: string, code: string, label: string, description: string, sort_order: int, is_default: bool}>
     */
    public const CANONICAL_STATUSES = [
        [
            'entity_type' => 'user',
            'code' => 'active',
            'label' => 'Active',
            'description' => 'User account is active and allowed to authenticate',
            'sort_order' => 1,
            'is_default' => true,
        ],
        [
            'entity_type' => 'user',
            'code' => 'inactive',
            'label' => 'Inactive',
            'description' => 'User account is inactive and cannot authenticate',
            'sort_order' => 2,
            'is_default' => false,
        ],
        [
            'entity_type' => 'user',
            'code' => 'suspended',
            'label' => 'Suspended',
            'description' => 'User account is temporarily suspended',
            'sort_order' => 3,
            'is_default' => false,
        ],
        [
            'entity_type' => 'client',
            'code' => 'active',
            'label' => 'Active',
            'description' => 'Active client record',
            'sort_order' => 1,
            'is_default' => true,
        ],
        [
            'entity_type' => 'client',
            'code' => 'inactive',
            'label' => 'Inactive',
            'description' => 'Inactive client record',
            'sort_order' => 2,
            'is_default' => false,
        ],
        [
            'entity_type' => 'report_export',
            'code' => 'pending',
            'label' => 'Pending',
            'description' => 'Export job is queued and waiting to start',
            'sort_order' => 1,
            'is_default' => true,
        ],
        [
            'entity_type' => 'report_export',
            'code' => 'processing',
            'label' => 'Processing',
            'description' => 'Export file is currently being generated',
            'sort_order' => 2,
            'is_default' => false,
        ],
        [
            'entity_type' => 'report_export',
            'code' => 'completed',
            'label' => 'Completed',
            'description' => 'Export file is ready for download',
            'sort_order' => 3,
            'is_default' => false,
        ],
        [
            'entity_type' => 'report_export',
            'code' => 'failed',
            'label' => 'Failed',
            'description' => 'Export job failed during generation',
            'sort_order' => 4,
            'is_default' => false,
        ],
    ];

    public function run(): void
    {
        foreach (self::CANONICAL_STATUSES as $status) {
            Status::query()->updateOrCreate(
                [
                    'entity_type' => $status['entity_type'],
                    'code' => $status['code'],
                ],
                [
                    'label' => $status['label'],
                    'description' => $status['description'],
                    'sort_order' => $status['sort_order'],
                    'is_default' => $status['is_default'],
                ],
            );
        }
    }
}
