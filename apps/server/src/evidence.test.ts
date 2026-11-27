import assert from 'node:assert/strict';
import test from 'node:test';
import { sameEvidence, validateEvidence } from './evidence.ts';

test('keeps a value with a verbatim quote', () => {
  const result = { value: 125, evidence: 'Total: $125', gapReason: null };
  assert.deepEqual(validateEvidence('Invoice\nTotal: $125\n', result), result);
});

test('rejects an altered quote and records a missing field', () => {
  const altered = validateEvidence('Total: $125', { value: 125, evidence: 'Total:  $125', gapReason: null });
  assert.equal(altered.value, null);
  assert.match(altered.gapReason!, /absent/);
  assert.equal(validateEvidence('Invoice').gapReason, 'Field not found');
});

test('compares verified quotes across document offsets and line wrapping', () => {
  const oldQuote = 'Total Due: $125.00';
  const newQuote = 'Total Due:\n$125.00';
  const old = validateEvidence('Invoice\n' + oldQuote, { value: 125, evidence: oldQuote, gapReason: null });
  const revised = validateEvidence('Revision\nNew terms\n' + newQuote, { value: 125, evidence: newQuote, gapReason: null });
  assert.equal(sameEvidence(old.evidence, revised.evidence), true);
  assert.equal(sameEvidence(old.evidence, 'Total Due: $126.00'), false);
  assert.equal(sameEvidence(null, null), false);
});
