import fs from 'node:fs/promises';
import { Router } from 'express';
import { isUploadBucket, storage } from '../lib/storage.js';
import { requireAuth } from '../middleware/auth.js';

export const uploadsRouter = Router();

uploadsRouter.get('/:bucket/:filename', async (req, res, next) => {
  const { bucket, filename } = req.params;
  if (!isUploadBucket(bucket)) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  if (bucket !== 'cms') {
    await new Promise<void>((resolve, reject) => {
      requireAuth(req, res, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    if (res.headersSent) return;
  }

  let filePath: string;
  try {
    filePath = storage.resolvePath(bucket, filename);
  } catch {
    res.status(400).json({ error: 'Invalid file path' });
    return;
  }

  try {
    await fs.access(filePath);
    res.setHeader(
      'Cache-Control',
      bucket === 'cms' ? 'public, max-age=86400' : 'private, max-age=3600'
    );
    res.sendFile(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    next(err);
  }
});
