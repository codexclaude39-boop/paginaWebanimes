import crypto from 'node:crypto';

/** Lower-case, strip accents/punctuation, collapse whitespace. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Exact-duplicate fingerprint: same type + same prompt + same answer set (order-independent). */
export function questionFingerprint(type: string, prompt: string, extra: string[]): { text: string; hash: string } {
  const text = normalizeText(prompt);
  const hash = crypto
    .createHash('sha256')
    .update(`${type}|${normalizeText(prompt)}|${extra.map(normalizeText).sort().join('|')}`)
    .digest('hex');
  return { text, hash };
}

/** Token-set Jaccard similarity, used as a cheap in-process check. */
export function jaccard(a: string, b: string): number {
  const A = new Set(normalizeText(a).split(' ').filter((w) => w.length > 2));
  const B = new Set(normalizeText(b).split(' ').filter((w) => w.length > 2));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
