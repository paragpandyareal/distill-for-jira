// v3.3 Approved writes, part 2: APPLY. The ONLY file that writes to Jira. It is loaded by the page's resolver
// (resolver.js) and by chatapprove.js (one change at a time, only if the person switched it on), never by index.js, so no script (from the AI or from Try it) can reach it. A regression test
// checks that.
// Each approved proposal is applied AS THE PERSON who approved it (asUser), after re-reading the issue as them, so
// Jira's own permissions decide.
// Review 1 of A1: one winner per proposal (a "create only if absent" claim in storage); a time budget well inside the
// page's 25 s limit; refused if the issue changed since the person looked; every id gets a result line.
// Review 2 of A1: a proposal is used up only once a write to Jira was actually tried. If it is refused BEFORE any write
// (changed since you looked, cannot see it, Jira hiccup, move not allowed), the claim is released and it stays waiting.
// A storage error on one change never loses the others' results or the receipt. After a time-out no write starts.
// Each approval leaves its own receipt (ids, keys and outcomes; no comment text).
import { proposalsFor, summaryOf, cleanName, KEY, isAccount } from './proposals.js';
import { receiptsFor, newId } from './receipts.js';
import { redactText, guardText } from './policy.js';
import { assumeTrustedRoute } from '@forge/api';

export const MAX_APPLY = 50;
export const APPLY_BUDGET_MS = 18000;  // the resolver itself is stopped at 25 s
const START_MIN_MS = 6000;             // a change is only started if this much of the budget is left
const BATCH = 5;                       // changes applied side by side
const json = { Accept: 'application/json', 'Content-Type': 'application/json' };
const say = (s) => guardText(redactText(String(s ?? '')));
// Jira values compared and shown in ONE form (review 2 of A1): the same cleaning the page and the proposal use.
const norm = (s) => String(cleanName(String(s ?? '')) ?? '').toLowerCase();
const STILL = 'It is still waiting: refresh and decide again.';

// A comment as Atlassian document format: one paragraph per line.
export function adfFromText(text) {
  return { type: 'doc', version: 1, content: String(text).split('\n').map((l) => ({ type: 'paragraph', content: l ? [{ type: 'text', text: l }] : [] })) };
}

// Jira's own words for a refusal, emails hidden and trap text marked, kept short.
async function jiraWhy(res) {
  let raw = '';
  try { raw = await res.text(); } catch { /* none */ }
  let msg = '';
  try { const b = JSON.parse(raw); msg = [...(b.errorMessages || []), ...Object.values(b.errors || {})].join('; '); } catch { /* not JSON */ }
  msg = say(msg || `Jira said ${res.status}`);
  return msg.length > 200 ? `${msg.slice(0, 197)}...` : msg;
}

// seen: what the page showed when the person pressed Approve ({ status, assigneeId }); if absent, the state when the
// change was proposed. job.cancelled is set when the time budget runs out: no write starts after that.
// Returns { ok, message, wrote } where wrote = a write request was sent (so the proposal is used up).
async function applyOne(p, request, seen, job) {
  const path = (s) => assumeTrustedRoute(s); // the key is checked against KEY just below, before any use
  const write = (url, init) => { if (job.cancelled) throw new Error('cancelled'); job.wrote = true; return request(path(url), init); };
  if (!KEY.test(p.key)) return { ok: false, message: 'not a valid issue key' };
  // Re-check visibility and the current state, as the person, right before writing.
  const cur = await request(path(`/rest/api/3/issue/${p.key}?fields=status,assignee`), { headers: { Accept: 'application/json' } });
  if (!cur.ok) return [403, 404].includes(cur.status) ? { ok: false, message: 'you can no longer see this issue (or it was deleted). Nothing changed.' }
    : { ok: false, keep: true, message: `${await jiraWhy(cur)}. Nothing changed. ${STILL}` };
  const issue = await cur.json();
  const nowStatus = issue.fields?.status?.name ?? '?', nowAssignee = issue.fields?.assignee?.accountId ?? null;
  if (p.kind === 'comment') {
    const r = await write(`/rest/api/3/issue/${p.key}/comment`, { method: 'POST', headers: json, body: JSON.stringify({ body: adfFromText(p.text) }) });
    return r.ok ? { ok: true, message: 'comment added' } : { ok: false, message: await jiraWhy(r) };
  }
  if (p.kind === 'assign') {
    if (nowAssignee === (p.accountId ?? null)) return { ok: true, message: 'already like this; nothing to do' };
    const expected = seen && typeof seen.assigneeId === 'string' || seen?.assigneeId === null ? seen.assigneeId : p.fromId;
    if (expected !== undefined && (expected ?? null) !== nowAssignee) return { ok: false, keep: true, message: `the assignee changed since you looked (now ${say(cleanName(issue.fields?.assignee?.displayName ?? 'Unassigned'))}). Nothing changed. ${STILL}` };
    const r = await write(`/rest/api/3/issue/${p.key}/assignee`, { method: 'PUT', headers: json, body: JSON.stringify({ accountId: p.accountId ?? null }) });
    return r.ok ? { ok: true, message: p.accountId ? `assigned to ${p.assigneeName}` : 'unassigned' } : { ok: false, message: await jiraWhy(r) };
  }
  if (p.kind === 'transition') {
    if (norm(nowStatus) === norm(p.toStatus)) return { ok: true, message: `already ${say(cleanName(nowStatus))}; nothing to do` };
    const expected = typeof seen?.status === 'string' && seen.status ? seen.status : p.from;
    if (expected && norm(expected) !== norm(nowStatus)) return { ok: false, keep: true, message: `the status changed since you looked (now ${say(cleanName(nowStatus))}). Nothing changed. ${STILL}` };
    const t = await request(path(`/rest/api/3/issue/${p.key}/transitions`), { headers: { Accept: 'application/json' } });
    if (!t.ok) return { ok: false, keep: true, message: `${await jiraWhy(t)}. Nothing changed. ${STILL}` };
    const hit = ((await t.json()).transitions || []).find((x) => norm(x?.to?.name) === norm(p.toStatus));
    if (!hit) return { ok: false, message: `that status change is not allowed from ${say(cleanName(nowStatus))}. Nothing changed.` };
    const r = await write(`/rest/api/3/issue/${p.key}/transitions`, { method: 'POST', headers: json, body: JSON.stringify({ transition: { id: hit.id } }) });
    return r.ok ? { ok: true, message: `moved ${say(cleanName(nowStatus))} -> ${say(cleanName(hit.to.name))}` } : { ok: false, message: await jiraWhy(r) };
  }
  return { ok: false, message: `unknown change type ${p.kind}` };
}

// ids: the proposals the person approved; seen: { [id]: { status, assigneeId } } as the page showed them.
// accountId comes from Forge's context, never from the page. budgetMs and startMinMs are for tests.
export async function approve(store, accountId, ids, request, seen = {}, budgetMs = APPLY_BUDGET_MS, startMinMs = START_MIN_MS, via = undefined) {
  if (!isAccount(accountId)) return { applied: 0, total: 0, results: [], error: 'No signed-in person.' };
  const started = Date.now(), left = () => budgetMs - (Date.now() - started);
  const all = [...new Set([].concat(ids || []).map(String))];
  const ps = proposalsFor(store);
  const results = all.slice(MAX_APPLY).map((id) => ({ id, ok: false, waiting: true, message: `not attempted: at most ${MAX_APPLY} at once. It is still waiting; approve it again.` }));
  const one = async (id) => {
    let p = null, claimed = false, t;
    const job = { cancelled: false, wrote: false };
    try {
      if (left() < startMinMs) return { id, ok: false, waiting: true, message: 'not attempted: time ran out for this batch. It is still waiting; approve it again.' };
      p = await ps.get(accountId, id);
      if (!p) return { id, ok: false, message: 'not found: it expired (24 h), was already approved or rejected, or is not yours' };
      const c = await ps.claim(accountId, id);
      if (c === 'busy') return { id, key: p.key, ok: false, message: 'already being approved or rejected (another click or tab). Nothing more was done.' };
      if (c !== 'won') return { id, key: p.key, ok: false, message: 'could not be started (storage problem). Nothing was written; try again.' };
      claimed = true;
      // Review 3 of A1: read it again while holding the claim, so a Reject that got in first is respected.
      if (!(await ps.get(accountId, id))) { await ps.release(accountId, id); claimed = false; return { id, key: p.key, ok: false, message: 'it was rejected (or expired) a moment ago. Nothing was written.' }; }
      const s = seen && typeof seen === 'object' && Object.hasOwn(seen, id) && seen[id] && typeof seen[id] === 'object' ? seen[id] : undefined;
      const r = await Promise.race([applyOne(p, request, s, job),
        new Promise((res) => { t = setTimeout(() => { job.cancelled = true; res({ ok: false, timedOut: true }); }, Math.max(1000, left())); })]);
      if (r.timedOut) {
        Object.assign(r, job.wrote ? { unsure: true, message: 'Jira did not answer in time, so this change may or may not have been made. Check the issue.' }
          : { keep: true, waiting: true, message: `Jira did not answer in time; nothing was written. ${STILL}` });
      }
      // Used up only once a write was tried (or it can never work: lost access, a move Jira does not allow).
      if (job.wrote || !r.keep) await ps.remove(accountId, id).catch(() => {});
      else await ps.release(accountId, id);
      return { id, key: p.key, kind: p.kind, summary: say(summaryOf(p)), ...r, keep: undefined, timedOut: undefined };
    } catch (e) {
      // Any storage or network failure: the other changes still report, and the receipt is still written.
      if (claimed && !job.wrote) await ps.release(accountId, id);
      if (claimed && job.wrote) await ps.remove(accountId, id).catch(() => {}); // review 3: written, so not "waiting" any more
      return { id, key: p?.key ?? null, kind: p?.kind ?? null, summary: p ? say(summaryOf(p)) : undefined, ok: false, unsure: job.wrote,
        message: job.wrote ? `could not confirm with Jira (${say(String(e?.message ?? e)).slice(0, 120)}). It may or may not have been made; check the issue.`
          : `could not be started (${say(String(e?.message ?? e)).slice(0, 120)}). Nothing was written; try again.` };
    } finally { clearTimeout(t); }
  };
  const head = all.slice(0, MAX_APPLY), done = [];
  for (let i = 0; i < head.length; i += BATCH) done.push(...await Promise.all(head.slice(i, i + BATCH).map(one)));
  results.unshift(...done);
  const applied = results.filter((r) => r.ok).length;
  let receipt = null;
  const tried = results.filter((r) => r.key && !r.waiting);
  if (tried.length) {
    try {
      receipt = await receiptsFor(store).save(accountId, { v: 2, id: newId(), at: new Date().toISOString(), source: 'apply', ...(via === 'chat' ? { via } : {}), code: null, ok: applied === tried.length && tried.length === results.length,
        applied: tried.map(({ id, key, kind, ok, unsure }) => ({ id, key, kind: kind ?? null, ok, ...(unsure ? { unsure: true } : {}) })), stats: {} });
    } catch { /* the changes are made; a missing receipt must not hide that */ }
  }
  return { applied, total: results.length, results, receipt };
}

// Review 2 of A1: a change that is being approved right now (claimed) is left alone and reported, so Reject in one tab
// never says "rejected" for a change another tab is applying.
export async function reject(store, accountId, ids) {
  if (!isAccount(accountId)) return { rejected: 0, busy: 0, failed: 0 };
  const ps = proposalsFor(store);
  let n = 0, busy = 0, failed = 0;
  // Review 3 of A1: Reject takes the same claim as Approve, so exactly one of them wins; the claim is kept afterwards,
  // so an Approve that read the proposal before it was removed cannot apply it.
  for (const id of [...new Set([].concat(ids || []).map(String))].slice(0, 100)) {
    if (!(await ps.get(accountId, id))) continue;
    const c = await ps.claim(accountId, id);
    if (c === 'busy') { busy++; continue; }
    if (c !== 'won') { failed++; continue; }
    // Review 4 of A1: a storage error on one never stops the rest, and frees the claim so it can be tried again.
    try { await ps.remove(accountId, id); n++; } catch { await ps.release(accountId, id); failed++; }
  }
  return { rejected: n, busy, failed };
}

// The page's list: each waiting proposal with the issue's CURRENT title and state, read live as the person (so the
// page never shows an issue they can no longer see). "Cannot see it" only for 403/404; any other failure says
// "could not check just now"; every key is looked up (10 at a time). Titles and names get the same cleaning as
// proposals (review 2 of A1), and the status sent back with Approve is in that same form.
export async function listPending(store, accountId, request) {
  if (!isAccount(accountId)) return [];
  const rows = await proposalsFor(store).list(accountId);
  const seen = new Map();
  const keys = [...new Set(rows.map((p) => p.key))].filter((k) => KEY.test(k));
  const look = async (key) => {
    try {
      const r = await request(assumeTrustedRoute(`/rest/api/3/issue/${key}?fields=summary,status,assignee`), { headers: { Accept: 'application/json' } });
      if (r.ok) { const b = await r.json(); seen.set(key, { title: cleanName(b.fields?.summary ?? ''), status: cleanName(b.fields?.status?.name ?? ''), assignee: b.fields?.assignee ? cleanName(b.fields.assignee.displayName) : null, assigneeId: b.fields?.assignee?.accountId ?? null }); }
      else seen.set(key, [403, 404].includes(r.status) ? { gone: true } : { unknown: true });
    } catch { seen.set(key, { unknown: true }); }
  };
  for (let i = 0; i < keys.length; i += 10) await Promise.all(keys.slice(i, i + 10).map(look));
  // Review 3 of A1: a proposal someone is approving (or whose clean-up failed after it was applied) is shown as busy.
  const busy = new Set();
  const ps = proposalsFor(store);
  for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map(async (p) => { if (await ps.isClaimed(accountId, p.id)) busy.add(p.id); }));
  return rows.map((p) => ({ id: p.id, busy: busy.has(p.id) || undefined, at: p.at, key: p.key, kind: p.kind, summary: say(summaryOf(p)), text: p.kind === 'comment' ? p.text : undefined,
    from: p.from ?? null, to: p.kind === 'transition' ? p.toStatus : p.kind === 'assign' ? (p.assigneeName || 'Unassigned') : undefined,
    toId: p.kind === 'assign' ? (p.accountId ?? null) : undefined,
    now: seen.get(p.key) ?? { unknown: true } }));
}
