// v2.26 Receipts: every run leaves a small record its own user can look at and re-run later ("answers you can check").
// What is kept: who (account id, as the key), when, where from, the exact script, a fingerprint (SHA-256) of the
// WHOLE answer, its shape ("a list of 15 items") and the run's stats. No Jira content at all: no answer text, no error
// text, no raw data. Each record deletes itself after 30 days (Forge storage time-to-live), so no clean-up job runs.
// Records are per user: every read and write uses the caller's own account id from Forge's context, never an input.
import { createHash } from 'node:crypto';

export const RECEIPT_DAYS = 30;
const ACCOUNT = /^[A-Za-z0-9:_-]{1,128}$/;
const ID = /^\d{16}-[a-z0-9]{6}$/;


// Newest first when keys are listed in order: the id starts with (a big number minus the time).
export function newId(now = Date.now()) {
  return `${String(9e15 - now).padStart(16, '0')}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
}
// '#' never appears in an account id, so one user's prefix can never match another user's keys.
const keyFor = (accountId, id) => `r:${accountId}#${id}`;

// What kind of failure, in a few words, without any of the error's own text (which can quote Jira data).
export function errorKind(e) {
  const s = String(e ?? '');
  if (/Time limit reached/.test(s)) return 'time limit';
  if (/Memory limit reached/.test(s)) return 'memory limit';
  if (/Call limit reached|request limit reached/i.test(s)) return 'call limit';
  const j = /Jira (\d{3})/.exec(s); if (j) return `Jira error ${j[1]}`;
  if (/could not read Jira as you/.test(s)) return 'access not allowed yet';
  return 'script error';
}
const textHash = (t) => createHash('sha256').update(String(t)).digest('hex');
const STORED_MAX_BYTES = 200 * 1024; // Forge's limit is 240 KiB per value; stay well under it

// The record for one finished run. `response` is the reply that went back; `answer` is the WHOLE answer's text and
// shape from the sandbox (review of receipts: a fingerprint of a cut answer missed changes in the cut part).
// Review of receipts: NO Jira content is stored (no preview, no error text, no warning text). The answer can only be
// seen again by re-running, live, as the person asking, so a receipt never shows what someone can no longer see.
export function buildReceipt({ id, source, code, response, answer, proposalIds = [], now = Date.now() }) {
  const s = response.stats || {};
  const r = {
    v: 2, id, at: new Date(now).toISOString(), source, code: String(code),
    ok: !!response.ok,
    ...(response.ok && answer ? { resultHash: textHash(answer.text), answerChars: answer.text.length, shape: answer.shape } : {}),
    ...(response.ok ? {} : { errorKind: errorKind(response.error) }),
    ...(response.warnings ? { warningCount: response.warnings.length } : {}),
    // v3.3: the ids of the changes this run proposed (ids only, no text), so a proposal can be traced to its run.
    ...(proposalIds.length ? { proposalIds } : {}),
    stats: { ms: s.ms, jiraRequests: s.jiraRequests, rawBytesKeptInSandbox: s.rawBytesKeptInSandbox,
      personalFieldsRemoved: s.privacy?.personalFieldsRemoved, emailsHidden: s.privacy?.emailsHiddenInOutput },
  };
  // Size by stored bytes, not characters (review: control characters grow 6x when stored). A script too big to keep
  // is left out; the receipt then says it cannot be re-run.
  if (Buffer.byteLength(JSON.stringify(r)) > STORED_MAX_BYTES) { r.code = null; r.codeTooBig = true; }
  return r;
}

// store: { set(key, value, opts), get(key), list(prefix, limit) } so tests can pass a fake; the real one wraps @forge/kvs.
export function receiptsFor(store) {
  return {
    async save(accountId, receipt) {
      if (!ACCOUNT.test(String(accountId))) throw new Error('no account');
      await store.set(keyFor(accountId, receipt.id), receipt, { ttl: { unit: 'DAYS', value: RECEIPT_DAYS } });
      return receipt.id;
    },
    async get(accountId, id) {
      if (!ACCOUNT.test(String(accountId)) || !ID.test(String(id))) return null;
      const r = await store.get(keyFor(accountId, id));
      return r && r.id === id ? r : null;
    },
    async list(accountId, limit = 30) {
      if (!ACCOUNT.test(String(accountId))) return [];
      const rows = await store.list(`r:${accountId}#`, Math.max(1, Math.min(100, limit)));
      const cutoff = Date.now() - RECEIPT_DAYS * 86400000; // expiry can lag up to 48 h; hide what has expired
      return rows.filter((r) => r && Date.parse(r.at) >= cutoff).sort((a, b) => (a.id < b.id ? -1 : 1));
    },
  };
}

// The real store. Imported lazily so local tests never load Forge's storage client.
export async function forgeStore() {
  const { kvs, WhereConditions } = await import('@forge/kvs');
  return {
    set: (k, v, o) => kvs.set(k, v, o),
    get: (k) => kvs.get(k),
    delete: (k) => kvs.delete(k),
    // v3.3: true only for the one caller whose write created the key (Forge refuses a second one).
    claim: async (k, v) => { await kvs.set(k, v, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { unit: 'DAYS', value: 2 } }); return true; },
    list: async (prefix, limit) => (await kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(limit).getMany()).results.map((r) => r.value),
  };
}
