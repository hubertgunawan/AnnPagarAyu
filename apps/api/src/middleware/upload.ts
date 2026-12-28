import type { UploadBucket } from '@ann/shared';
import multer from 'multer';
import { HttpError } from '../lib/http.js';
import { storage } from '../lib/storage.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
});

export function singleImageUpload(fieldName: string) {
  return upload.single(fieldName);
}

export async function saveUploadedImage(
  bucket: UploadBucket,
  file: Express.Multer.File
): Promise<{ filename: string; url: string }> {
  try {
    return await storage.save({
      bucket,
      mimeType: file.mimetype,
      data: file.buffer,
    });
  } catch (err) {
    throw new HttpError(400, err instanceof Error ? err.message : 'Invalid image upload');
  }
}
