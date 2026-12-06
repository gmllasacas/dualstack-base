<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdateProfileRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->merge([
            'firstName' => is_string($this->input('firstName')) ? trim($this->input('firstName')) : $this->input('firstName'),
            'lastName' => is_string($this->input('lastName')) ? trim($this->input('lastName')) : $this->input('lastName'),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'firstName' => ['required', 'string', 'min:1', 'max:100'],
            'lastName' => ['required', 'string', 'min:1', 'max:100'],
        ];
    }
}
