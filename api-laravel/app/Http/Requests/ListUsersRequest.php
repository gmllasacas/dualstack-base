<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ListUsersRequest extends FormRequest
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
            'search' => ['nullable', 'string', 'max:100'],
            'status' => ['nullable', 'string', 'max:40'],
            'roleId' => ['nullable', 'uuid'],
            'sortBy' => ['nullable', Rule::in(['createdAt', 'email', 'firstName', 'status'])],
            'sortOrder' => ['nullable', Rule::in(['asc', 'desc'])],
        ];
    }
}
