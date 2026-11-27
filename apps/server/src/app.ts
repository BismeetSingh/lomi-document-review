import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import { documentsRouter } from './documents/routes.js';
import { reviewsRouter } from './reviews/routes.js';

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'PDF exceeds 10 MiB' : error.message });
    return;
  }
  if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    res.status(error.status).json({ error: 'Invalid or oversized JSON body' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Unexpected server error' });
};

export function createApp() {
  const app = express();
  app.use('/documents', documentsRouter);
  app.use('/values', reviewsRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/values', reviewsRouter);
  app.use(express.static(fileURLToPath(new URL('../../web/dist/', import.meta.url))));
  app.use(handleError);
  return app;
}
