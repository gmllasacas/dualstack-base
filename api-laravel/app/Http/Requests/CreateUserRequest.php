<?php

namespace App\Http\Requests;

use App\Services\ConfigurationService;
use App\Support\PasswordPolicy;
use Illuminate\Foundation\Http\FormRequest;

class CreateUserRequest extends FormRequest
{
    private ?int $resolvedMinLength = null;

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
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => PasswordPolicy::rules($this->minLength()),
            'firstName' => ['required', 'string', 'max:100'],
            'lastName' => ['required', 'string', 'max:100'],
            'status' => ['sometimes', 'string', 'max:40'],
            'roleIds' => ['sometimes', 'array'],
            'roleIds.*' => ['required', 'uuid', 'distinct'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'password.min' => __('api.validation.passwordMinLength', ['minLength' => $this->minLength()]),
        ];
    }

    private function minLength(): int
    {
        return $this->resolvedMinLength ??= PasswordPolicy::resolveMinLength(app(ConfigurationService::class));
    }
}
