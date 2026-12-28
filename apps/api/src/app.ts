import { formatWIB } from '@ann/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { ZodError } from 'zod';
import { config } from './config.js';
import { getPgErrorCode, HttpError } from './lib/http.js';
import { assetsRouter } from './routes/assets.js';
import {
  assignmentsRouter,
  eventAssignmentsRouter,
  eventBookRouter,
} from './routes/assignments.js';
import { eventAttendanceRouter, guestOpsRouter } from './routes/attendance.js';
import { authRouter } from './routes/auth.js';
import { adminCmsRouter, publicCmsRouter } from './routes/cms.js';
import { dashboardRouter } from './routes/dashboard.js';
import { eventsRouter } from './routes/events.js';
import { eventGuestBookShareRouter, publicGuestBookShareRouter } from './routes/guestBookShares.js';
import { eventGuestsRouter, guestsRouter } from './routes/guests.js';
import { eventLayoutRouter } from './routes/layouts.js';
import { paymentsRouter } from './routes/payments.js';
import { purchasesRouter } from './routes/purchases.js';
import { reportsRouter } from './routes/reports.js';
import { restaurantsRouter } from './routes/restaurants.js';
import { uploadsRouter } from './routes/uploads.js';
import { usersRouter } from './routes/users.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.WEB_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timeWIB: formatWIB(new Date()) });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/public/guest-book', publicGuestBookShareRouter);
  app.use('/api/public', publicCmsRouter);
  app.use('/api/uploads', uploadsRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/restaurants', restaurantsRouter);
  app.use('/api/events/:eventId/guests', eventGuestsRouter);
  app.use('/api/events/:eventId/guest-book-share', eventGuestBookShareRouter);
  app.use('/api/events/:eventId/assignments', eventAssignmentsRouter);
  app.use('/api/events/:eventId/attendance', eventAttendanceRouter);
  app.use('/api/events/:eventId/book', eventBookRouter);
  app.use('/api/events/:eventId/layout', eventLayoutRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/assignments', assignmentsRouter);
  app.use('/api/guests', guestOpsRouter);
  app.use('/api/guests', guestsRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/purchases', purchasesRouter);
  app.use('/api/assets', assetsRouter);
  app.use('/api/cms', adminCmsRouter);
  app.use('/api/reports', reportsRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: err.issues[0]?.message ?? 'Validation failed',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    if (err instanceof HttpError) {
      res.status(err.status).json({
        error: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      });
      return;
    }

    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file exceeds the maximum allowed size'
          : err.message;
      res.status(400).json({ error: message });
      return;
    }

    const pgCode = getPgErrorCode(err);
    if (pgCode === '23505') {
      res.status(409).json({ error: 'A record with this unique value already exists' });
      return;
    }
    if (pgCode === '23503') {
      res.status(409).json({ error: 'Operation conflicts with a linked record' });
      return;
    }
    if (pgCode === '22P02') {
      res.status(400).json({ error: 'Invalid input syntax or identifier' });
      return;
    }

    if (config.NODE_ENV !== 'production') {
      console.error(err);
    }

    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
