// v3.3 Approved writes, part 1: PROPOSALS. A script (from the AI or Try it) can only propose a change; nothing is
// written to Jira here. The person who ran it sees each proposal on the Distill page ("Changes to approve") and
// approves or rejects it there (apply.js, loaded only by the page's resolver, never by distill-run).
// Records are per user: the key starts with the caller's own account id from Forge's context, never an input, so only
// the creator can list, approve or reject them. Each record deletes itself after 1 day (storage time-to-live) and is
// treated as expired after 24 h (the time-to-live can lag).
import { redactText, guardText } from './policy.js';

export const PROPOSAL_HOURS = 24;
export const MAX_PER_RUN = 20;      // proposals one run may make
export const MAX_PENDING = 100;     // proposals one person may have waiting
export const COMMENT_MAX = 5000;    // characters in a proposed comment
const ACCOUNT_RE = /^[A-Za-z0-9:_-]{1,128}$/;
// Review 1 of A1: String(undefined) is "undefined", a valid-looking shared bucket. Only a real string counts.
const ACCOUNT = { test: (a) => typeof a === 'string' && a !== 'undefined' && a !== 'null' && ACCOUNT_RE.test(a) };
const ID = /^\d{16}-[a-z0-9]{6}$/;
export const isAccount = (a) => ACCOUNT.test(a);
export const KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

// Newest first when listed in key order (same scheme as receipts).
export function newProposalId(now = Date.now()) {
  return `${String(9e15 - now).padStart(16, '0')}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
}
const keyFor = (accountId, id) => `p:${accountId}#${id}`;

// Text the AI wrote for a comment: emails hidden and trap text marked BEFORE it is stored or shown (PLAN A1). The
// counters let the reply say what was changed.
// Review 1 of A1: direction-changing and zero-width characters are removed too, so the approval screen shows the
// text in the order it will be posted.
// Review 2 of A1: more of them (Arabic letter mark, word joiners, line/paragraph separators, soft hyphen, blank-looking
// letters) and every control character except the line break.
// Built from code numbers (no escapes in the source: a literal U+2028 in a regex literal is a syntax error).
const HIDDEN_RANGES = [[0x00, 0x09], [0x0b, 0x1f], [0x7f, 0x9f], [0xad], [0x61c], [0x115f], [0x180e], [0x200b, 0x200f], [0x2028, 0x202e],
  [0x2060, 0x2064], [0x2066, 0x206f], [0x2800], [0x3164], [0xfeff]];
const INVISIBLE = new RegExp(`[${HIDDEN_RANGES.map(([a, b]) => String.fromCharCode(a) + (b ? `-${String.fromCharCode(b)}` : '')).join('')}]`, 'g');
export function cleanText(text) {
  const red = { redacted: 0 }, safety = { flagged: 0 };
  const out = guardText(redactText(String(text).replace(/\r\n?/g, '\n').replace(INVISIBLE, ''), red), safety);
  return { text: out, emailsHidden: red.redacted, marked: safety.flagged };
}
// Names and status names from Jira that are stored with a proposal get the same treatment (review 1 of A1).
export const cleanName = (s) => (s == null ? s : cleanText(String(s).replace(/\s+/g, ' ').slice(0, 200)).text);

// One line a person can read: "KAN-30: Status In Progress -> Done". Built from stored values only, on one line.
export function summaryOf(p) {
  const short = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' '); return s.length > n ? `${s.slice(0, n - 3)}...` : s; };
  if (p.kind === 'comment') return `${p.key}: add a comment ("${short(p.text, 60)}")`;
  if (p.kind === 'assign') return `${p.key}: Assignee ${p.from || 'Unassigned'} -> ${p.assigneeName || 'Unassigned'}`;
  if (p.kind === 'transition') return `${p.key}: Status ${p.from || '?'} -> ${p.toStatus}`;
  return `${p.key}: ${p.kind}`;
}

// The change in full, exactly as the person must see it before saying yes.
export function changeText(p) {
  if (p.kind === 'comment') return `Add comment: ${p.text}`;
  // The account id is what gets written; two people can share a name (review 1 of chat approval).
  if (p.kind === 'assign') return `Assignee: ${p.from || 'Unassigned'} -> ${p.accountId ? `${p.assigneeName || '?'} (account ${p.accountId})` : 'Unassigned'}`;
  if (p.kind === 'transition') return `Status: ${p.from || '?'} -> ${p.toStatus}`;
  return null;
}

const live = (p, now) => p && Date.parse(p.at) + PROPOSAL_HOURS * 3600000 > now;

// store: { set(key, value, opts), get(key), list(prefix, limit), delete(key) } so tests can pass a fake.
export function proposalsFor(store) {
  return {
    // Saves a run's proposals. Returns [{ id, summary }] for the ones saved, plus how many did not fit.
    // Review 1 of A1: Forge storage queries return at most 100 at a time, so 100 waiting (or more, while expired
    // ones linger) counts as full. The sets run side by side so a run's proposals are saved quickly.
    async saveAll(accountId, staged, now = Date.now()) {
      if (!ACCOUNT.test(accountId)) throw new Error('no account');
      const waiting = (await store.list(`p:${accountId}#`, MAX_PENDING)).filter((p) => live(p, now)).length;
      const room = Math.max(0, MAX_PENDING - waiting);
      const ps = staged.slice(0, room).map((s) => ({ v: 1, id: newProposalId(now), at: new Date(now).toISOString(), ...s }));
      // Review 2 of A1: report exactly which saves worked, so a partial failure is never called "none saved".
      const done = await Promise.allSettled(ps.map((p) => store.set(keyFor(accountId, p.id), p, { ttl: { unit: 'DAYS', value: 1 } })));
      const ok = ps.filter((_, i) => done[i].status === 'fulfilled');
      return { saved: ok.map((p) => ({ id: p.id, summary: summaryOf(p), change: changeText(p) })), notSaved: staged.length - ps.length, failed: ps.length - ok.length };
    },
    async get(accountId, id, now = Date.now()) {
      if (!ACCOUNT.test(accountId) || !ID.test(String(id))) return null;
      const p = await store.get(keyFor(accountId, id));
      return p && p.id === id && live(p, now) ? p : null;
    },
    async list(accountId, now = Date.now()) {
      if (!ACCOUNT.test(accountId)) return [];
      const rows = await store.list(`p:${accountId}#`, MAX_PENDING);
      return rows.filter((p) => live(p, now)).sort((a, b) => (a.id < b.id ? -1 : 1));
    },
    // Review 1 of A1: one winner per proposal. The claim is a "write only if it does not exist yet" in Forge storage,
    // so two Approve presses at the same moment cannot both apply it. Any failure counts as not claimed (safe side).
    // Review 3 of A1: returns 'won', 'busy' (someone else holds it) or 'error' (storage problem: nothing was done).
    async claim(accountId, id) {
      if (!ACCOUNT.test(accountId) || !ID.test(String(id))) return 'error';
      const key = `c:${accountId}#${id}`;
      try { return (await store.claim(key, { at: new Date().toISOString() })) === true ? 'won' : 'error'; } catch {
        try { return (await store.get(key)) ? 'busy' : 'error'; } catch { return 'error'; }
      }
    },
    // Review 2 of A1: a claim is released when the change was refused BEFORE anything was written, so the proposal
    // stays waiting and can be decided again; isClaimed lets Reject leave alone a change that is being approved.
    async release(accountId, id) {
      if (!ACCOUNT.test(accountId) || !ID.test(String(id))) return;
      try { await store.delete(`c:${accountId}#${id}`); } catch { /* expires in 2 days anyway */ }
    },
    async isClaimed(accountId, id) {
      if (!ACCOUNT.test(accountId) || !ID.test(String(id))) return false;
      try { return !!(await store.get(`c:${accountId}#${id}`)); } catch { return true; }
    },
    async remove(accountId, id) {
      if (!ACCOUNT.test(accountId) || !ID.test(String(id))) return false;
      await store.delete(keyFor(accountId, id));
      return true;
    },
  };
}
