// v2.24 (red team R16, C36; plan L3): a search that finds 0 issues is checked once, as the user, for names in its
// JQL that do not exist or that the user cannot see. Jira's enhanced search answers a misspelled or invisible project,
// a misspelled status and an unknown field all with a silent "0 issues" (checked live 5 Dec 2026), which an AI then
// reports as fact. Pure functions here (tests call them directly); the Jira calls are in index.js.

// The values of `<word> = x` and `<word> in (a, b)` clauses (negations are ignored: "!= x" and "not in" say nothing
// about whether x exists). Quotes are removed; functions such as currentUser() are skipped.
// Review 1 of bundle 11: text searched with ~ or !~ is free text, not JQL ("summary ~ \"fix status = Broken\"" must not
// be read as a status clause), so quoted text after those operators is blanked before any parsing.
export const stripSearchText = (jql) => String(jql).replace(/(!?~)\s*("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)/g, '$1 ""');
const KEYWORDS = new Set(['empty', 'null']);

export function clauseValues(jql, word) {
  const out = [];
  const s = stripSearchText(jql);
  const one = new RegExp(`(?:^|[\\s(])${word}\\s*=\\s*("[^"]*"|'[^']*'|[^\\s()"',]+)`, 'gi');
  const many = new RegExp(`(?:^|[\\s(])${word}\\s+in\\s*\\(([^)]*)\\)`, 'gi');
  for (const m of s.matchAll(one)) out.push(m[1]);
  for (const m of s.matchAll(many)) out.push(...(m[1].match(/"[^"]*"|'[^']*'|[^,\s][^,]*/g) || []));
  return [...new Set(out.map((v) => v.trim().replace(/^["']|["']$/g, '').trim()).filter((v) => v && !/\(\s*\)?$/.test(v) && !/^\d+$/.test(v) && !KEYWORDS.has(v.toLowerCase())))].slice(0, 10);
}

// Field names used at the start of a clause, e.g. `storypoints > 3` or `"Story Points" > 3`.
const OPS = '(?:!=|!~|>=|<=|=|~|>|<|not\\s+in\\b|in\\b|is\\b|was\\b|changed\\b)';
export function clauseFields(jql) {
  const s = stripSearchText(jql).replace(/\border\s+by\b[\s\S]*$/i, ''); // ORDER BY lists fields without operators
  const re = new RegExp(`(?:^|\\(|\\band\\b|\\bor\\b|\\bnot\\b)\\s*("[^"]+"|[A-Za-z_][\\w-]*(?:\\[[^\\]]*\\])?)\\s*${OPS}`, 'gi');
  return [...new Set([...s.matchAll(re)].map((m) => m[1].replace(/^"|"$/g, '').trim()))].slice(0, 10);
}

// JQL clauses that are real but never listed by /rest/api/3/field (checked live 5 Dec 2026, plus Jira's JQL docs).
export const JQL_ONLY = new Set(['text', 'watcher', 'watchers', 'issuelinktype', 'hierarchylevel', 'filter', 'savedfilter', 'request', 'organization', 'organizations', 'category', 'attachments', 'level', 'lastviewed', 'property', 'issue.property', 'sprint', 'epic link', 'parentepic', 'team']);

// Closest names by edit distance (for "did you mean"), never more than `n`.
function dist(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// Spaces and case ignored; a long shared start counts for a lot ("storypointz" -> "Story point estimate").
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
export function closest(word, names, n = 5) {
  const w = norm(word);
  if (!w) return [];
  const seen = new Set();
  return names.filter((x) => { const k = norm(x); if (!k || seen.has(k)) return false; seen.add(k); return true; })
    .map((x) => { const k = norm(x); let p = 0; while (p < w.length && p < k.length && w[p] === k[p]) p++;
      return [x, dist(w, k) / Math.max(w.length, k.length) - 0.6 * (p / w.length) - (k.includes(w) || w.includes(k) ? 0.3 : 0)]; })
    .filter((x) => x[1] < 0.45) // only names that are really close (live 5 Dec: "storypointz" got "Start date" without this)
    .sort((a, b) => a[1] - b[1]).slice(0, n).map((x) => x[0]);
}

const list = (xs, max) => (xs.length > max ? `${xs.slice(0, max).join(', ')} and ${xs.length - max} more` : xs.join(', '));

// Builds the warning from what Jira returned AS THE USER (so it can only name things the user can already see).
// lookups: { projects?: [{key,name}] | null, projectsComplete?: bool, statuses?: [name] | null, fields?: [clauseName] | null }
export function zeroWarning(jql, lookups) {
  const notes = [];
  const { projects, projectsComplete, statuses, fields } = lookups;
  if (projects) {
    const known = new Set(projects.flatMap((p) => [p.key, p.name]).map((x) => String(x).toLowerCase()));
    const missing = clauseValues(jql, 'project').filter((v) => !known.has(v.toLowerCase()));
    if (missing.length && projectsComplete !== false)
      notes.push(`No project ${missing.map((m) => `"${m}"`).join(', ')} is visible to you: it does not exist, or you do not have permission to see it, so 0 does not mean it is empty. Projects you can see: ${list(projects.map((p) => `${p.key} (${p.name})`), 20) || 'none'}.`);
  }
  if (statuses) {
    const known = new Set(statuses.map((s) => s.toLowerCase()));
    const missing = clauseValues(jql, 'status').filter((v) => !known.has(v.toLowerCase()));
    if (missing.length) notes.push(`No status named ${missing.map((m) => `"${m}"`).join(', ')} exists here. Statuses: ${list([...new Set(statuses)], 20)}.`);
  }
  if (fields) {
    // Typed clause names such as "Team[Team]" or "Start date[Date]" are matched with and without the [Type] part.
    const bare = (f) => f.toLowerCase().replace(/\s*\[[^\]]*\]$/, '');
    const known = new Set(fields.flatMap((f) => [f.toLowerCase(), bare(f)]));
    const missing = clauseFields(jql).filter((f) => !known.has(f.toLowerCase()) && !known.has(bare(f)) && !JQL_ONLY.has(bare(f)) && !/^cf\[\d+\]$/i.test(f) && !f.includes('.'));
    if (missing.length) {
      const near = closest(missing[0], fields.filter((f) => !/^cf\[|\]$/.test(f)));
      notes.push(`Jira does not know a field named ${missing.map((m) => `"${m}"`).join(', ')} (so the search may match nothing). ${near.length ? `Closest: ${near.join(', ')}.` : 'No field here has a close name.'}`);
    }
  }
  return notes.length ? `0 issues, and the JQL may be why. ${notes.join(' ')}` : null;
}
