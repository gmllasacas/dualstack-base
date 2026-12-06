import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import sharp from 'sharp';
import { ERROR_CODES } from '../constants/error-codes.js';
import { generateUuidV7 } from './uuid.util.js';

export interface UploadedImageFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

export interface ImageResizeOptions {
  width: number;
  height: number;
  fit: 'cover' | 'inside';
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function detectImageExtension(buffer: Buffer, mimetype: string): 'png' | 'jpg' | 'webp' | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return mimetype === 'image/png' ? 'png' : null;
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return mimetype === 'image/jpeg' || mimetype === 'image/jpg'
      ? 'jpg'
      : null;
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return mimetype === 'image/webp' ? 'webp' : null;
  }
  return null;
}

async function resizeImageBuffer(
  buffer: Buffer,
  ext: 'png' | 'jpg' | 'webp',
  resize: ImageResizeOptions,
): Promise<Buffer> {
  try {
    let pipeline = sharp(buffer)
      .rotate()
      .resize(resize.width, resize.height, {
        fit: resize.fit,
        withoutEnlargement: resize.fit === 'inside',
      });

    if (ext === 'png') {
      pipeline = pipeline.png();
    } else if (ext === 'webp') {
      pipeline = pipeline.webp({ quality: 90 });
    } else {
      pipeline = pipeline.jpeg({ quality: 90 });
    }

    return await pipeline.toBuffer();
  } catch {
    throw new UnprocessableEntityException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'i18n:errors.validationFailed',
      details: [
        {
          field: 'file',
          message: 'Image must be a valid PNG, JPEG, or WebP file',
        },
      ],
    });
  }
}

export async function saveUploadedImage(
  file: UploadedImageFile | undefined,
  storageSubdir: string,
  prefix: string,
  resize?: ImageResizeOptions,
): Promise<string> {
  if (!file || !file.buffer || file.size === 0) {
    throw new UnprocessableEntityException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'i18n:errors.validationFailed',
      details: [{ field: 'file', message: 'Image file is required' }],
    });
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new UnprocessableEntityException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'i18n:errors.validationFailed',
      details: [{ field: 'file', message: 'Image file must not exceed 2 MB' }],
    });
  }

  const ext = detectImageExtension(file.buffer, file.mimetype);
  if (!ext) {
    throw new UnprocessableEntityException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'i18n:errors.validationFailed',
      details: [
        {
          field: 'file',
          message: 'Image must be a valid PNG, JPEG, or WebP file',
        },
      ],
    });
  }

  const outputBuffer = resize
    ? await resizeImageBuffer(file.buffer, ext, resize)
    : file.buffer;

  const dir = path.resolve(process.cwd(), 'storage', storageSubdir);
  await fs.mkdir(dir, { recursive: true });
  const filename = `${prefix}-${generateUuidV7()}.${ext}`;
  await fs.writeFile(path.resolve(dir, filename), outputBuffer);
  return filename;
}

export async function resolveUploadedImage(
  filename: string,
  storageSubdir: string,
): Promise<{ filePath: string; contentType: string }> {
  if (!/^[a-z0-9-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
    throw new NotFoundException({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Asset not found',
    });
  }

  const dir = path.resolve(process.cwd(), 'storage', storageSubdir);
  const resolved = path.resolve(dir, filename);
  if (!resolved.startsWith(dir + path.sep)) {
    throw new NotFoundException({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Asset not found',
    });
  }

  try {
    await fs.access(resolved);
  } catch {
    throw new NotFoundException({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Asset not found',
    });
  }

  const ext = path.extname(filename).toLowerCase();
  const contentType =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';

  return { filePath: resolved, contentType };
}
