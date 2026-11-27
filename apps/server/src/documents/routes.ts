import { Router } from 'express';
import multer from 'multer';
import { fields } from '../db.js';
import { createDocument, createVersion, getDocument, getProgress, listDocuments, retryDocument } from './repository.js';

export const documentsRouter = Router();
const upload = multer({ limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2 } });
const isPdf = (file: Express.Multer.File | undefined): file is Express.Multer.File =>
  file?.buffer.subarray(0, 5).toString('ascii') === '%PDF-';

documentsRouter.get('/:id/versions/:number', async (req, res) => {
  const number = Number(req.params.number);
  const document = Number.isInteger(number) && number > 0 && number <= 2147483647
    ? await getDocument(req.params.id, number) : null;
  if (!document) {
    res.status(404).json({ error: 'Document version not found' });
    return;
  }
  res.json(document);
});

documentsRouter.post<{ id: string }>('/:id/versions', upload.single('file'), async (req, res) => {
  if (!isPdf(req.file)) {
    res.status(400).json({ error: 'Upload a PDF in the file field' });
    return;
  }
  const result = await createVersion(req.params.id, req.file.buffer);
  if (result.kind !== 'created') {
    res.status(result.kind === 'busy' ? 409 : 404).json({
      error: result.kind === 'busy' ? 'Wait for the current extraction to finish' : 'Document not found',
    });
    return;
  }
  res.location(`/documents/${req.params.id}/versions/${result.version.version}`)
    .status(202).json({ id: req.params.id, ...result.version });
});

documentsRouter.get('/', async (_req, res) => {
  res.json(await listDocuments());
});

documentsRouter.get('/:id', async (req, res) => {
  const document = await getDocument(req.params.id);
  if (!document) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  res.json(document);
});

documentsRouter.get('/:id/progress', async (req, res) => {
  const progress = await getProgress(req.params.id);
  if (!progress) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  res.json(progress);
});

documentsRouter.post('/', upload.single('file'), async (req, res) => {
  const type: unknown = req.body?.type;
  if (typeof type !== 'string' || !Object.hasOwn(fields, type)) {
    res.status(400).json({ error: 'Select a supported document type' });
    return;
  }
  const file = req.file;
  if (!isPdf(file)) {
    res.status(400).json({ error: 'Upload a PDF in the file field' });
    return;
  }
  const title = typeof req.body.title === 'string' && req.body.title.trim()
    ? req.body.title.trim()
    : file.originalname;
  const document = await createDocument(type, title, file.buffer);
  res.location(`/documents/${document.id}`).status(202).json(document);
});

documentsRouter.post('/:id/retry', async (req, res) => {
  const version = await retryDocument(req.params.id);
  if (!version) {
    res.status(409).json({ error: 'No failed current version to retry' });
    return;
  }
  res.status(202).json({ id: req.params.id, ...version });
});
