<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ListStatusesRequest extends FormRequest
{
    public const ENTITY_TYPES = ['user', 'client', 'report_export'];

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
            'entityType' => ['nullable', 'string', Rule::in(self::ENTITY_TYPES)],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'entityType.in' => __('api.validation.invalidEntityType'),
        ];
    }
}
