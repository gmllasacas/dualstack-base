<?php

namespace App\Http\Resources;

use App\Support\DateHelper;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ClientResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $row = (object) $this->resource;

        $createdBy = null;
        if (! empty($row->creator_id) && ! empty($row->creator_email)) {
            $createdBy = [
                'id' => (string) $row->creator_id,
                'email' => (string) $row->creator_email,
                'firstName' => (string) $row->creator_first_name,
                'lastName' => (string) $row->creator_last_name,
            ];
        }

        return [
            'id' => (string) $row->id,
            'name' => (string) $row->name,
            'email' => (string) $row->email,
            'phone' => $row->phone !== null ? (string) $row->phone : null,
            'company' => $row->company !== null ? (string) $row->company : null,
            'status' => (string) $row->status,
            'notes' => $row->notes !== null ? (string) $row->notes : null,
            'createdBy' => $createdBy,
            'createdAt' => DateHelper::toIsoString($row->created_at),
            'updatedAt' => DateHelper::toIsoString($row->updated_at),
        ];
    }
}
