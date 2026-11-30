<?php

namespace App\Http\Requests;

use App\Services\ReportService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class CreateReportExportRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'type' => ['required', Rule::in(ReportService::EXPORT_TYPES)],
            'format' => ['required', Rule::in(ReportService::EXPORT_FORMATS)],
            'filters' => ['nullable', 'array'],
            'filters.from' => ['nullable', 'date'],
            'filters.to' => ['nullable', 'date'],
            'filters.status' => ['nullable', 'string', 'max:40'],
            'filters.action' => ['nullable', 'string', 'max:100'],
            'filters.resourceType' => ['nullable', 'string', 'max:100'],
            'filters.actorId' => ['nullable', 'uuid'],
        ];
    }
}
