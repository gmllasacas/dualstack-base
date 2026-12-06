<?php

namespace App\Http\Requests;

use App\Services\ConfigurationService;
use App\Support\PasswordPolicy;
use Illuminate\Foundation\Http\FormRequest;

class ChangePasswordRequest extends FormRequest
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
            'currentPassword' => ['required', 'string'],
            'newPassword' => PasswordPolicy::rules($this->minLength()),
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'newPassword.min' => __('api.validation.passwordMinLength', ['minLength' => $this->minLength()]),
        ];
    }

    private function minLength(): int
    {
        return $this->resolvedMinLength ??= PasswordPolicy::resolveMinLength(app(ConfigurationService::class));
    }
}
