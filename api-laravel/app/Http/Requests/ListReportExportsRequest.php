<?php

namespace App\Http\Requests;

use App\Services\ReportService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ListReportExportsRequest extends FormRequest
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
            'page' => ['nullable', 'integer', 'min:1'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:100'],
            'type' => ['nullable', Rule::in(ReportService::EXPORT_TYPES)],
            'status' => ['nullable', 'string', 'max:40'],
            'sortOrder' => ['nullable', Rule::in(['asc', 'desc'])],
        ];
    }
}
