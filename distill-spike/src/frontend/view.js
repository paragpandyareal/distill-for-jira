// B1/B3/B4 (7 Dec): what the page shows, worked out without React so it can be tested (tests/regression.mjs, VIEW
// tests). Everything here only REARRANGES what a run returned: no number is invented, and the raw answer stays one
// click away ("Show raw answer").

const KEY_RE = /^[A-Z][A-Z0-9_]{0,49}-\d{1,9}$/;
export const isKey = (v) => typeof v === 'string' && KEY_RE.test(v);

// "daysSinceUpdate" -> "Days since update"; "byPerson" -> "By person"; "openWorkItems" -> "Open work items".
export function humanize(name) {
  // Words in capitals (JQL, AI) keep their capitals; every other word is lower case after the first.
  const words = String(name).replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').trim().split(/\s+/)
    .map((w) => (w.length > 1 && w === w.toUpperCase() && /[A-Z]/.test(w) ? w : w.toLowerCase()));
  const s = words.join(' ');
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isScalar = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const fmtNum = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 100) / 100));

// A cell's text. Short scalars as they are, lists joined, anything bigger as compact JSON (cut).
export function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return fmtNum(v);
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && v.every(isScalar)) return v.map(cellText).join('; ');
  if (typeof v === 'function' || typeof v === 'symbol') return '';
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 160 ? `${s.slice(0, 157)}...` : s;
}

// Own values only (review 1 of phase B: a column called "constructor" or "toString" read the inherited function).
const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
export const MAX_LIST = 50;    // plain values shown as lines; the raw answer has the rest
export const MAX_ROWS = 500;   // table rows sent to the page (shown 10 a page)

// Columns of a list of objects: in the order they first appear, at most 8.
function columnsOf(rows) {
  const cols = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  return cols.slice(0, 8);
}

// One block per part of the answer. Kinds:
//   text   { text }                     a sentence or a note
//   stats  { items: [{ label, value }] } numbers and yes/no values at the top level, as cards
//   items  { title, columns, rows, keys } a list of work items (rows have a work item key): key links, status lozenge
//   table  { title, columns, rows }     any other list of objects, or counts per name
//   list   { title, items }             a list of plain values
//   json   { title, value }             anything else, as JSON
export function answerBlocks(result) {
  const blocks = [];
  const stats = [];
  const add = (title, v) => {
    if (typeof v === 'number' || typeof v === 'boolean') { stats.push({ label: humanize(title), value: cellText(v) }); return; }
    if (typeof v === 'string') { blocks.push({ kind: 'text', title: title ? humanize(title) : null, text: v }); return; }
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) {
      if (!v.length) { blocks.push({ kind: 'text', title: humanize(title), text: 'None.' }); return; }
      if (v.every(isScalar)) { blocks.push({ kind: 'list', title: humanize(title), items: v.slice(0, MAX_LIST).map(cellText), more: Math.max(0, v.length - MAX_LIST) }); return; }
      if (v.every(isPlain)) {
        const columns = columnsOf(v);
        const rows = v.slice(0, MAX_ROWS).map((r) => columns.map((c) => cellText(own(r, c))));
        // A work item key column: at least 80% of the rows hold a key there (review 1: "UTF-8" or "SHA-256" looked
        // like keys). Only cells that ARE keys get a link (the page checks isKey again).
        const keyCol = columns.findIndex((c) => v.filter((r) => isKey(own(r, c))).length >= Math.max(1, Math.ceil(v.length * 0.8)));
        const more = Math.max(0, v.length - rows.length);
        if (keyCol >= 0) {
          blocks.push({ kind: 'items', title: humanize(title), columns: columns.map(humanize), rows, keyCol, more,
            statusCol: columns.findIndex((c) => /^status(name)?$/i.test(c)), keys: [...new Set(v.map((r) => own(r, columns[keyCol])).filter(isKey))] });
        } else blocks.push({ kind: 'table', title: humanize(title), columns: columns.map(humanize), rows, more });
        return;
      }
      blocks.push({ kind: 'json', title: humanize(title), value: v });
      return;
    }
    if (isPlain(v)) {
      const entries = Object.entries(v);
      if (!entries.length) { blocks.push({ kind: 'text', title: humanize(title), text: 'None.' }); return; }
      // Counts per name: { "Ana": 3, "Raj": 5 } -> two columns, biggest first.
      if (entries.every(([, x]) => typeof x === 'number')) {
        const rows = entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_ROWS).map(([k, x]) => [k, cellText(x)]);
        blocks.push({ kind: 'table', title: humanize(title), columns: ['Name', 'Count'], rows, more: entries.length - rows.length });
        return;
      }
      // Per name, a few numbers each: { "Ana": { total: 3, "To Do": 1 } } -> one row per name, biggest total first.
      if (entries.every(([, x]) => isPlain(x) && Object.values(x).every((y) => typeof y === 'number'))) {
        const cols = [];
        for (const [, x] of entries) for (const k of Object.keys(x)) if (!cols.includes(k)) cols.push(k);
        const sortCol = cols.includes('total') ? 'total' : cols[0];
        const rows = entries.sort((a, b) => (own(b[1], sortCol) || 0) - (own(a[1], sortCol) || 0)).slice(0, MAX_ROWS).map(([k, x]) => [k, ...cols.map((c) => cellText(own(x, c) ?? 0))]);
        blocks.push({ kind: 'table', title: humanize(title), columns: ['Name', ...cols.map(humanize)], rows, more: entries.length - rows.length });
        return;
      }
      if (entries.every(([, x]) => isScalar(x))) {
        blocks.push({ kind: 'table', title: humanize(title), columns: ['Field', 'Value'], rows: entries.slice(0, MAX_ROWS).map(([k, x]) => [humanize(k), cellText(x)]), more: Math.max(0, entries.length - MAX_ROWS) });
        return;
      }
      blocks.push({ kind: 'json', title: humanize(title), value: v });
    }
  };
  if (isPlain(result)) for (const [k, v] of Object.entries(result)) add(k, v);
  else if (Array.isArray(result)) add('Answer', result);
  else if (typeof result === 'string') blocks.push({ kind: 'text', title: null, text: result });
  else if (typeof result === 'number' || typeof result === 'boolean') stats.push({ label: 'Answer', value: cellText(result) });
  else if (result !== undefined && result !== null) blocks.push({ kind: 'json', title: null, value: result });
  return stats.length ? [{ kind: 'stats', items: stats }, ...blocks] : blocks;
}

// A Jira search link for "Open these in Jira" (at most 50 keys, Jira's own URL length is the limit).
export const jqlLink = (keys) => `/issues/?jql=${encodeURIComponent(`key in (${keys.slice(0, 50).join(',')}) ORDER BY key ASC`)}`;

// A lozenge colour for a status name, from its words only (the answer carries names, not categories).
export function statusLook(name) {
  const s = String(name || '').toLowerCase();
  if (/done|closed|resolved|complete|shipped/.test(s)) return 'success';
  if (/progress|review|testing|doing|qa|blocked/.test(s)) return 'inprogress';
  return 'default';
}

// 0 is "0 KB" and anything below 1 KB says so (review 1: 0 bytes showed as "1 KB").
export const kb = (n) => (!n || n <= 0 ? '0 KB' : n < 1024 ? 'under 1 KB' : n >= 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
export const plural = (n, one, many) => `${fmtNum(n)} ${n === 1 ? one : many}`;

// B3 trust tiles for one run, from the run's own stats. H2/H3 wording (PLAN v3): "Read inside Atlassian" and what
// came out; "Profile fields removed" with the four fields named; no "would have seen".
export function trustTiles(out) {
  const s = out?.stats || {};
  const answerChars = JSON.stringify(out?.result ?? null)?.length ?? 0;
  const read = s.rawBytesKeptInSandbox || 0;
  const tiles = [
    { label: 'Read inside Atlassian', value: kb(read), hint: 'Jira data the instructions read' },
    // Review 1: the AI also gets a short note and these numbers, so this is the answer's size, not "all the AI gets".
    { label: 'Answer', value: plural(answerChars, 'character', 'characters'), hint: 'what comes out, with a short note' },
    { label: 'Profile fields removed', value: fmtNum(s.privacy?.personalFieldsRemoved || 0), hint: 'email, avatar, time zone, locale' },
    { label: 'Time', value: `${((s.ms || 0) / 1000).toFixed(1)} s`, hint: plural(s.jiraRequests || 0, 'Jira request', 'Jira requests') },
  ];
  const lines = [`Ran as you, never as the app. Every Jira request was checked against an allowed list.${s.receipt ? ' A receipt was saved.' : ''}`];
  const emails = s.privacy?.emailsHiddenInOutput || 0;
  if (emails) lines.push(`${plural(emails, 'email address', 'email addresses')} typed in work item text ${emails === 1 ? 'was' : 'were'} hidden on the way out.`);
  if (s.safety?.instructionLikeTextMarked) lines.push(`${plural(s.safety.instructionLikeTextMarked, 'sentence that reads', 'sentences that read')} like an order to an AI ${s.safety.instructionLikeTextMarked === 1 ? 'was' : 'were'} marked as untrusted.`);
  const before = read > 0 ? `The instructions read ${kb(read)} inside Atlassian. The answer that came out is ${plural(answerChars, 'character', 'characters')}.` : null;
  return { tiles, lines, before };
}

// B4 trust strip: the person's own receipts (last 30 days), added up. Only numbers the receipts hold.
// Review 1: questions only (not re-runs, approvals, or the answer shown when the page opens); AI means your AI
// assistant or the Rovo agent; `capped` when the page read its limit, so the label can say "your last N" instead of
// "30 days".
export function trustSummary(receipts, limit = 100) {
  const all = (receipts || []).filter(Boolean);
  const runs = all.filter((r) => !['apply', 'rerun', 'start'].includes(r.source));
  const sum = (f) => runs.reduce((a, r) => a + (Number(r.stats?.[f]) || 0), 0);
  const approvals = all.filter((r) => r.source === 'apply');
  return {
    capped: (receipts || []).length >= limit,
    runs: runs.length,
    fromAi: runs.filter((r) => r.source === 'ai' || r.source === 'agent').length,
    readInside: sum('rawBytesKeptInSandbox'),
    profileFieldsRemoved: sum('personalFieldsRemoved'),
    emailsHidden: sum('emailsHidden'),
    changesApplied: approvals.reduce((a, r) => a + (r.applied || []).filter((x) => x.ok).length, 0),
  };
}

// B9: the newest receipt of a question asked through Distill's MCP tools (source 'ai': any MCP client, including a
// Rovo Studio agent given the tools), or null. The built-in Rovo agent (source 'agent') does not count.
export function lastFromAi(receipts) {
  return (receipts || []).filter((r) => r && r.source === 'ai' && r.at).sort((a, b) => (a.at < b.at ? 1 : -1))[0] || null;
}

// "6 Dec, 10:28 am" in the person's own time zone (the page runs in their browser).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function when(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0');
  const year = d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}, ${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}
