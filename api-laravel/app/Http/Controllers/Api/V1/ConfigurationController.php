<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\ConfigurationService;
use App\Support\ApiResponse;
use App\Support\RequestContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class ConfigurationController extends Controller
{
    public function __construct(
        private readonly ConfigurationService $configurationService,
    ) {}

    public function public(Request $request): JsonResponse
    {
        return ApiResponse::success(
            $this->configurationService->getPublic(),
            200,
            $request,
        );
    }

    public function asset(string $filename): BinaryFileResponse
    {
        $asset = $this->configurationService->resolveAsset($filename);

        return response()->file($asset['filePath'], [
            'Content-Type' => $asset['contentType'],
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'public, max-age=31536000, immutable',
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'group' => ['nullable', 'string', 'max:50'],
        ]);

        return ApiResponse::success(
            $this->configurationService->findAll($validated['group'] ?? null),
            200,
            $request,
        );
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'entries' => ['required', 'array', 'min:1', 'max:50'],
            'entries.*.key' => ['required', 'string', 'max:100'],
            'entries.*.value' => ['nullable', 'string', 'max:20000'],
        ]);

        return ApiResponse::success(
            $this->configurationService->update(
                $validated['entries'],
                RequestContext::actor($request),
                RequestContext::meta($request),
            ),
            200,
            $request,
        );
    }

    public function uploadLogo(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:png,jpg,jpeg,webp', 'max:2048'],
        ]);

        /** @var \Illuminate\Http\UploadedFile $file */
        $file = $request->file('file');

        return ApiResponse::success(
            $this->configurationService->uploadLogo(
                $file,
                RequestContext::actor($request),
                RequestContext::meta($request),
            ),
            200,
            $request,
        );
    }

    public function uploadIcon(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:png,jpg,jpeg,webp', 'max:2048'],
        ]);

        /** @var \Illuminate\Http\UploadedFile $file */
        $file = $request->file('file');

        return ApiResponse::success(
            $this->configurationService->uploadIcon(
                $file,
                RequestContext::actor($request),
                RequestContext::meta($request),
            ),
            200,
            $request,
        );
    }

    public function uploadLoginImage(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:png,jpg,jpeg,webp', 'max:2048'],
        ]);

        /** @var \Illuminate\Http\UploadedFile $file */
        $file = $request->file('file');

        return ApiResponse::success(
            $this->configurationService->uploadLoginImage(
                $file,
                RequestContext::actor($request),
                RequestContext::meta($request),
            ),
            200,
            $request,
        );
    }
}
