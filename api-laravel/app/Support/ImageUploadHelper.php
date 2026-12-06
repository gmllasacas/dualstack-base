<?php

namespace App\Support;

use App\Exceptions\ApiException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;

final class ImageUploadHelper
{
    public static function saveUploadedImage(
        UploadedFile $file,
        string $storageSubdir,
        string $prefix,
        ?int $targetWidth = null,
        ?int $targetHeight = null,
        string $fit = 'inside',
    ): string {
        $mime = (string) ($file->getMimeType() ?? '');
        $ext = match ($mime) {
            'image/png' => 'png',
            'image/jpeg', 'image/jpg' => 'jpg',
            'image/webp' => 'webp',
            default => null,
        };

        if ($ext === null) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [['field' => 'file', 'message' => 'Image must be a valid PNG, JPEG, or WebP file']],
            );
        }

        if (! function_exists('imagecreatefromstring')) {
            throw new ApiException(
                errorCode: ErrorCodes::INTERNAL_ERROR,
                statusCode: 500,
                message: __('api.errors.internalError'),
            );
        }

        $dir = storage_path('app/private/'.$storageSubdir);
        if (! is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $filename = $prefix.'-'.Str::uuid7()->toString().'.'.$ext;
        $destination = $dir.DIRECTORY_SEPARATOR.$filename;

        self::resizeAndSave($file->getRealPath(), $destination, $ext, $targetWidth, $targetHeight, $fit);

        return $filename;
    }

    private static function resizeAndSave(
        string|false $sourcePath,
        string $destination,
        string $ext,
        ?int $targetWidth,
        ?int $targetHeight,
        string $fit,
    ): void {
        if ($sourcePath === false || ! is_file($sourcePath)) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [['field' => 'file', 'message' => 'Image must be a valid PNG, JPEG, or WebP file']],
            );
        }

        $raw = file_get_contents($sourcePath);
        $src = $raw !== false ? @imagecreatefromstring($raw) : false;
        if ($src === false) {
            throw new ApiException(
                errorCode: ErrorCodes::VALIDATION_ERROR,
                statusCode: 422,
                message: __('api.errors.validationFailed'),
                details: [['field' => 'file', 'message' => 'Image must be a valid PNG, JPEG, or WebP file']],
            );
        }

        $srcW = imagesx($src);
        $srcH = imagesy($src);

        if ($targetWidth === null || $targetHeight === null) {
            $dstW = max(1, $srcW);
            $dstH = max(1, $srcH);
            $cropW = $srcW;
            $cropH = $srcH;
            $srcX = 0;
            $srcY = 0;
        } elseif ($fit === 'cover') {
            $dstW = $targetWidth;
            $dstH = $targetHeight;
            $srcRatio = $srcW / max(1, $srcH);
            $dstRatio = $dstW / max(1, $dstH);

            if ($srcRatio > $dstRatio) {
                $cropH = $srcH;
                $cropW = (int) round($srcH * $dstRatio);
                $srcX = (int) floor(($srcW - $cropW) / 2);
                $srcY = 0;
            } else {
                $cropW = $srcW;
                $cropH = (int) round($srcW / $dstRatio);
                $srcX = 0;
                $srcY = (int) floor(($srcH - $cropH) / 2);
            }
        } else {
            $scale = min(1.0, $targetWidth / max(1, $srcW), $targetHeight / max(1, $srcH));
            $dstW = max(1, (int) round($srcW * $scale));
            $dstH = max(1, (int) round($srcH * $scale));
            $cropW = $srcW;
            $cropH = $srcH;
            $srcX = 0;
            $srcY = 0;
        }

        $dst = imagecreatetruecolor($dstW, $dstH);
        if ($dst === false) {
            imagedestroy($src);
            throw new ApiException(
                errorCode: ErrorCodes::INTERNAL_ERROR,
                statusCode: 500,
                message: __('api.errors.internalError'),
            );
        }

        if ($ext === 'png' || $ext === 'webp') {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            $transparent = imagecolorallocatealpha($dst, 0, 0, 0, 127);
            if ($transparent !== false) {
                imagefilledrectangle($dst, 0, 0, $dstW, $dstH, $transparent);
            }
        }

        imagecopyresampled($dst, $src, 0, 0, $srcX, $srcY, $dstW, $dstH, $cropW, $cropH);

        $saved = match ($ext) {
            'png' => imagepng($dst, $destination),
            'webp' => imagewebp($dst, $destination, 90),
            default => imagejpeg($dst, $destination, 90),
        };

        imagedestroy($src);
        imagedestroy($dst);

        if (! $saved) {
            throw new ApiException(
                errorCode: ErrorCodes::INTERNAL_ERROR,
                statusCode: 500,
                message: __('api.errors.internalError'),
            );
        }
    }

    /**
     * @return array{filePath: string, contentType: string}
     */
    public static function resolveUploadedImage(string $filename, string $storageSubdir): array
    {
        if (preg_match('/^[a-z0-9-]+\.(png|jpg|jpeg|webp)$/i', $filename) !== 1) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: 'Asset not found',
            );
        }

        $dir = realpath(storage_path('app/private/'.$storageSubdir));
        if ($dir === false) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: 'Asset not found',
            );
        }

        $resolved = realpath($dir.DIRECTORY_SEPARATOR.$filename);
        if ($resolved === false || ! str_starts_with($resolved, $dir.DIRECTORY_SEPARATOR) || ! is_file($resolved)) {
            throw new ApiException(
                errorCode: ErrorCodes::NOT_FOUND,
                statusCode: 404,
                message: 'Asset not found',
            );
        }

        $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
        $contentType = match ($ext) {
            'png' => 'image/png',
            'webp' => 'image/webp',
            default => 'image/jpeg',
        };

        return ['filePath' => $resolved, 'contentType' => $contentType];
    }
}
