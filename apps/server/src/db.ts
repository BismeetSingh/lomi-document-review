import pg from 'pg';
import { readFile } from 'node:fs/promises';

export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const fixtures = new URL('../../../fixtures/', import.meta.url);
export const fields: Record<string, {field: string; type: string}[]> =
  JSON.parse(await readFile(new URL('expected-fields.json', fixtures), 'utf8'));

export async function transaction<T>(run: (client: pg.PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
