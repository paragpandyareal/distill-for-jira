import { runDistill } from './index.js';
import { receiptsFor } from './receipts.js';
import { questionTitle } from './samples.js';

// "Try it" tab. Runs a script through EXACTLY the same path as the AI's distill-run tool (same sandbox, same
// allow-list, same privacy and safety pass, as the person who pressed Run). There is no second code path.
export const MAX_PAGE_CODE = 20000;
export async function runFromPage(code, request, meta = {}) {
  if (typeof code !== 'string' || !code.trim()) return { ok: false, error: 'Write a script first.' };
  if (code.length > MAX_PAGE_CODE) return { ok: false, error: `Script too long (${code.length} characters, max ${MAX_PAGE_CODE}).` };
  return JSON.parse(await runDistill({ code }, request, {}, meta));
}

// Receipts tab: the caller's own receipts only (the account id comes from Forge's context, not from the page).
// A receipt holds no Jira content, so this list shows only the script, when, where from, the answer's shape and stats.
// B6 (7 Dec): `limit` lets the page load more (30 by default, at most 100, the storage query's own cap), and each row
// has a name: the question title when the script is one of the ready-made questions, else null (the page then names
// it by where it came from).
export async function listReceipts(store, accountId, limit = 30) {
  const n = Math.max(1, Math.min(100, Math.floor(Number(limit)) || 30));
  const rows = await receiptsFor(store).list(accountId, n);
  return rows.map(({ id, at, source, ok, code, codeTooBig, shape, answerChars, errorKind, warningCount, stats, proposalIds, applied, via }) => ({
    id, at, source, ok, code, canRerun: !!code && !codeTooBig, title: questionTitle(code),
    firstLine: String(code ?? '').split('\n').find((l) => l.trim() && !l.trim().startsWith('//'))?.trim().slice(0, 120) ?? '',
    shape, answerChars, errorKind, warningCount, stats,
    // v3.3: a run that proposed changes, and an approval (which has no script, so it cannot be re-run).
    proposed: proposalIds?.length || 0, applied: applied || null, via: via || null,
  }));
}

// Re-run: the stored script runs again NOW, as the person asking (it is their own receipt), and the fingerprint of
// the new WHOLE answer (from the new run's own receipt) is compared with the stored one. Stored scripts skip the
// page's typing limit (review of receipts: AI scripts up to the storage limit must still re-run).
export async function rerun(store, accountId, id, request) {
  const rs = receiptsFor(store);
  const old = await rs.get(accountId, id);
  if (!old) return { ok: false, error: 'That receipt was not found (receipts are kept for 30 days).' };
  if (!old.code) return { ok: false, error: 'This script was too big to keep, so it cannot be run again.' };
  const out = JSON.parse(await runDistill({ code: old.code }, request, {}, { accountId, source: 'rerun', store }));
  const now = out.stats?.receipt ? await rs.get(accountId, out.stats.receipt) : null;
  const before = old.ok ? 'answer' : 'error';
  const same = out.ok && old.ok && old.v === 2 && !!now?.resultHash && now.resultHash === old.resultHash;
  // Only receipts with the whole-answer fingerprint (v2) can be compared (review 2 of receipts).
  const comparable = out.ok && old.ok && old.v === 2 && !!now?.resultHash && !!old.resultHash;
  return { ...out, comparedWith: { id: old.id, at: old.at, before, same, comparable } };
}
