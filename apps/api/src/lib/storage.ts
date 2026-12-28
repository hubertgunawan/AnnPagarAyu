import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  BUCKET_MAX_BYTES,
  UPLOAD_BUCKETS,
  type UploadBucket,
} from '@ann/shared';
import { config } from '../config.js';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export interface SaveFileInput {
  bucket: UploadBucket;
  mimeType: string;
  data: Buffer;
}

export interface StorageService {
  ensureBuckets(): Promise<void>;
  save(input: SaveFileInput): Promise<{ filename: string; url: string }>;
  resolvePath(bucket: string, filename: string): string;
  delete(bucket: UploadBucket, filename: string): Promise<void>;
}

export function isUploadBucket(value: string): value is UploadBucket {
  return (UPLOAD_BUCKETS as readonly string[]).includes(value);
}

export class LocalDiskStorage implements StorageService {
  private readonly rootDir: string;

  constructor(rootDir: string = config.uploadRoot) {
    this.rootDir = path.resolve(rootDir);
  }

  async ensureBuckets(): Promise<void> {
    await Promise.all(
      UPLOAD_BUCKETS.map((bucket) =>
        fs.mkdir(path.join(this.rootDir, bucket), { recursive: true })
      )
    );
  }

  async save({ bucket, mimeType, data }: SaveFileInput): Promise<{ filename: string; url: string }> {
    if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType)) {
      throw new Error(`Unsupported file type: ${mimeType}`);
    }
    const maxBytes = BUCKET_MAX_BYTES[bucket];
    if (data.byteLength === 0 || data.byteLength > maxBytes) {
      throw new Error(`File size must be between 1 byte and ${maxBytes} bytes`);
    }

    const ext = MIME_TO_EXT[mimeType];
    const filename = `${crypto.randomUUID()}${ext}`;
    const targetPath = this.resolvePath(bucket, filename);

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, data);

    return { filename, url: `/api/uploads/${bucket}/${filename}` };
  }

  resolvePath(bucket: string, filename: string): string {
    if (!isUploadBucket(bucket)) {
      throw new Error('Invalid upload bucket');
    }
    if (
      !filename ||
      filename.includes('\0') ||
      filename.includes('/') ||
      filename.includes('\\') ||
      path.basename(filename) !== filename
    ) {
      throw new Error('Invalid filename');
    }

    const bucketDir = path.resolve(this.rootDir, bucket);
    const resolved = path.resolve(bucketDir, filename);
    if (!resolved.startsWith(`${bucketDir}${path.sep}`)) {
      throw new Error('Path traversal rejected');
    }
    return resolved;
  }

  async delete(bucket: UploadBucket, filename: string): Promise<void> {
    const filePath = this.resolvePath(bucket, filename);
    try {
      await fs.unlink(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
}

export const storage = new LocalDiskStorage();
