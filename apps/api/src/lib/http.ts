import { UPLOAD_BUCKETS, type UploadBucket } from '@ann/shared';
import { uuidSchema } from '@ann/shared';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
  }
}

export function parseUuidParam(value: string | string[] | undefined, label = 'ID'): string {
  const raw = typeof value === 'string' ? value : '';
  const result = uuidSchema.safeParse(raw);
  if (!result.success) {
    throw new HttpError(400, `Invalid ${label}`);
  }
  return result.data;
}

export function extractUploadFilename(url: string | null, bucket: UploadBucket): string | null {
  if (!url) return null;
  const prefix = `/api/uploads/${bucket}/`;
  if (!url.startsWith(prefix)) return null;
  const filename = url.slice(prefix.length);
  if (!filename || filename.includes('/') || filename.includes('\\')) return null;
  return filename;
}

export function isValidBucket(value: string): value is UploadBucket {
  return (UPLOAD_BUCKETS as readonly string[]).includes(value);
}

export function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string') return direct;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === 'string') return causeCode;
  }
  return undefined;
}
