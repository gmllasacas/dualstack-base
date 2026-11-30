<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Status extends Model
{
    use HasUuids;

    protected $fillable = [
        'entity_type',
        'code',
        'label',
        'description',
        'sort_order',
        'is_default',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'is_default' => 'boolean',
        ];
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class, 'status_id');
    }

    public function clients(): HasMany
    {
        return $this->hasMany(Client::class, 'status_id');
    }

    public function reportExports(): HasMany
    {
        return $this->hasMany(ReportExport::class, 'status_id');
    }
}
