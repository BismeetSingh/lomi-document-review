export function validateEvidence(text: string, result?: {
  value: string | number | null;
  evidence: string | null;
  gapReason: string | null;
}) {
  if (result?.value == null || String(result.value).trim() === '') {
    return { value: null, evidence: null, gapReason: result?.gapReason?.trim() || 'Field not found' };
  }
  if (!result.evidence?.trim() || !text.includes(result.evidence)) {
    return { value: null, evidence: null, gapReason: 'Source quote is absent from the parsed PDF' };
  }
  return { value: result.value, evidence: result.evidence, gapReason: null };
}

export function sameEvidence(previous: string | null, current: string | null) {
  const normalize = (quote: string) => quote.trim().replace(/\s+/gu, ' ');
  return previous !== null && current !== null && normalize(previous) === normalize(current);
}
