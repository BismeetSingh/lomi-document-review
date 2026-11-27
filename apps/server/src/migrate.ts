import { readFile } from 'node:fs/promises';
import { db, fixtures, transaction } from './db.js';

await transaction(async (client) => {
  await client.query(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
  const manifest = JSON.parse(await readFile(new URL('documents.json', fixtures), 'utf8'));
  for (const document of manifest) {
    await client.query('INSERT INTO documents(id,type,title) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [document.id, document.type, document.title]);
    const first = document.versions.find((version: {version: number}) => version.version === 1);
    const pdf = await readFile(new URL(first.file, fixtures));
    await client.query('INSERT INTO versions(document_id,number,pdf) VALUES ($1,1,$2) ON CONFLICT DO NOTHING',
      [document.id, pdf]);
  }
});
await db.end();
