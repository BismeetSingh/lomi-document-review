import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.SMOKE_URL ?? 'http://127.0.0.1:3000';

async function request(path, options, expected = 200) {
  const response = await fetch(base + path, options);
  const data = await response.json();
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(data)}`);
  return data;
}

async function upload(path, filename, bytes, type) {
  const body = new FormData();
  body.set('file', new Blob([bytes], { type: 'application/pdf' }), filename);
  if (type) body.set('type', type);
  const job = await request(path, { method: 'POST', body }, 202);
  assert.equal(job.status, 'queued');
  return job;
}

async function waitFor(path, status) {
  const deadline = Date.now() + 75_000;
  while (Date.now() < deadline) {
    const doc = await request(path);
    if (doc.status === status) return doc;
    assert(!['failed', 'extracted'].includes(doc.status), `${path}: ${doc.error ?? doc.status}`);
    await delay(500);
  }
  assert.fail(`${path}: timed out waiting for ${status}`);
}

function checkQuotes(doc) {
  for (const value of doc.values) {
    if (value.value === null) assert(value.gapReason?.trim());
    else assert(value.evidence?.trim() && doc.parsedText.includes(value.evidence), value.field);
  }
}

const fixture = name => readFile(new URL(`../fixtures/documents/${name}`, import.meta.url));
const seeded = await request('/documents');
for (const id of ['doc-invoice-001', 'doc-lease-001', 'doc-report-001']) {
  assert(seeded.some(doc => doc.id === id), `Missing seed ${id}`);
}
const report = await waitFor('/documents/doc-report-001', 'extracted');
checkQuotes(report);
const missing = report.values.find(value => value.field === 'median_household_income');
assert.equal(missing?.value, null);
assert(missing.gapReason?.trim());

const invoice = await upload('/documents', 'invoice-001.pdf', await fixture('invoice-001.pdf'), 'invoice');
const path = `/documents/${invoice.id}`;
const first = await waitFor(path, 'extracted');
assert.equal(first.values.length, 5);
checkQuotes(first);
for (const value of first.values) {
  const review = value.field === 'vendor_name'
    ? { decision: 'corrected', correctedValue: value.value, note: 'Smoke test correction' }
    : { decision: 'approved' };
  await request(`/values/${value.id}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(review),
  }, 201);
}
const history = await request(path + '/versions/1');
await upload(path + '/versions', 'invoice-001.v2.pdf', await fixture('invoice-001.v2.pdf'));
const second = await waitFor(path, 'extracted');
checkQuotes(second);
assert.equal(second.version, 2);
assert.deepEqual(await request(path + '/progress'), { pending: 2, approved: 0, corrected: 0, carriedOver: 3 });
const pending = second.values.filter(value => !value.review);
assert.deepEqual(pending.map(value => value.field).sort(), ['due_date', 'total_amount']);
assert(pending.every(value => value.previous?.review));
assert(second.values.some(value => value.review?.carriedFrom && value.review.note === 'Smoke test correction'));
assert.deepEqual(await request(path + '/versions/1'), history);

const broken = await upload('/documents', 'broken.pdf', '%PDF-1.4\nBroken smoke test fixture', 'invoice');
const brokenPath = `/documents/${broken.id}`;
assert.match((await waitFor(brokenPath, 'failed')).error, /extract text|EPIPE/i);
await request(brokenPath + '/retry', { method: 'POST' }, 202);
assert.match((await waitFor(brokenPath, 'failed')).error, /extract text|EPIPE/i);
console.log('Passed: seed, live gaps and quotes, review carry-over, history, parser failure and retry.');
