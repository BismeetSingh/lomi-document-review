import { randomUUID } from 'node:crypto';
import { db, transaction } from '../db.js';

type VersionSummary = {
  versionId: string;
  version: number;
  status: 'queued' | 'extracting' | 'extracted' | 'failed';
};
type DocumentSummary = VersionSummary & {
  id: string;
  title: string;
  type: string;
  error: string | null;
};

const documentQuery = `
  SELECT d.id, d.title, d.type, v.id AS "versionId", v.number AS version,
         v.status, v.error
  FROM documents d
  JOIN LATERAL (
    SELECT id, number, status, error FROM versions
    WHERE document_id = d.id ORDER BY number DESC LIMIT 1
  ) v ON true
`;

export async function listDocuments() {
  return (await db.query<DocumentSummary>(documentQuery + ' ORDER BY d.created_at DESC, d.id')).rows;
}

export async function getDocument(id: string, version?: number) {
  const query = version === undefined ? documentQuery
    : documentQuery.replace('WHERE document_id = d.id', 'WHERE document_id = d.id AND number = $2');
  const result = await db.query<DocumentSummary>(query + ' WHERE d.id = $1', version === undefined ? [id] : [id, version]);
  const document = result.rows[0];
  if (!document) return null;
  const values = document.status === 'extracted'
    ? (await db.query(`
        SELECT v.id, v.field, v.value, v.evidence, v.gap_reason AS "gapReason",
          CASE WHEN r.value_id IS NULL THEN NULL ELSE jsonb_build_object(
            'decision', r.decision, 'correctedValue', r.corrected_value,
            'note', r.note, 'carriedFrom', r.carried_from
          ) END AS review,
          CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object(
            'value', p.value, 'evidence', p.evidence, 'gapReason', p.gap_reason,
            'review', CASE WHEN pr.value_id IS NULL THEN NULL ELSE jsonb_build_object(
              'decision', pr.decision, 'correctedValue', pr.corrected_value, 'note', pr.note
            ) END
          ) END AS previous
        FROM extracted_values v LEFT JOIN reviews r ON r.value_id=v.id
        LEFT JOIN extracted_values p ON p.id=v.previous_id
        LEFT JOIN reviews pr ON pr.value_id=p.id
        WHERE v.version_id = $1 ORDER BY v.field
      `, [document.versionId])).rows
    : [];
  const versionData = await db.query<{ parsedText: string | null }>(
    'SELECT parsed_text AS "parsedText" FROM versions WHERE id=$1', [document.versionId],
  );
  return { ...document, parsedText: versionData.rows[0].parsedText, values };
}

export async function createVersion(id: string, pdf: Buffer) {
  return transaction(async (client) => {
    const document = await client.query('SELECT id FROM documents WHERE id=$1 FOR UPDATE', [id]);
    if (!document.rowCount) return { kind: 'missing' } as const;
    const { rows: [latest] } = await client.query<{number: number; status: VersionSummary['status']}>(
      'SELECT number,status FROM versions WHERE document_id=$1 ORDER BY number DESC LIMIT 1 FOR UPDATE', [id],
    );
    if (latest.status === 'queued' || latest.status === 'extracting') return { kind: 'busy' } as const;
    const { rows: [version] } = await client.query<VersionSummary>(
      'INSERT INTO versions(document_id,number,pdf) VALUES ($1,$2,$3) RETURNING id AS "versionId", number AS version, status',
      [id, latest.number + 1, pdf],
    );
    return { kind: 'created', version } as const;
  });
}

export async function getProgress(id: string) {
  const result = await db.query(`
    SELECT COUNT(v.id) FILTER (WHERE r.value_id IS NULL)::int AS pending,
           COUNT(*) FILTER (WHERE r.decision='approved' AND r.carried_from IS NULL)::int AS approved,
           COUNT(*) FILTER (WHERE r.decision='corrected' AND r.carried_from IS NULL)::int AS corrected,
           COUNT(*) FILTER (WHERE r.carried_from IS NOT NULL)::int AS "carriedOver"
    FROM LATERAL (
      SELECT id FROM versions WHERE document_id=$1 ORDER BY number DESC LIMIT 1
    ) latest
    LEFT JOIN extracted_values v ON v.version_id=latest.id
    LEFT JOIN reviews r ON r.value_id=v.id
    GROUP BY latest.id
  `, [id]);
  return result.rows[0] ?? null;
}

export async function createDocument(type: string, title: string, pdf: Buffer) {
  const id = randomUUID();
  return transaction(async (client) => {
    await client.query('INSERT INTO documents (id, type, title) VALUES ($1, $2, $3)', [id, type, title]);
    const result = await client.query<VersionSummary>(
      'INSERT INTO versions (document_id, number, pdf) VALUES ($1, 1, $2) RETURNING id AS "versionId", number AS version, status',
      [id, pdf],
    );
    return { id, ...result.rows[0] };
  });
}

export async function retryDocument(id: string) {
  const result = await db.query<VersionSummary>(`
    UPDATE versions SET status='queued', attempt=attempt+1, error=NULL
    WHERE id=(SELECT id FROM versions WHERE document_id=$1 ORDER BY number DESC LIMIT 1)
      AND status='failed'
    RETURNING id AS "versionId", number AS version, status
  `, [id]);
  return result.rows[0] ?? null;
}
