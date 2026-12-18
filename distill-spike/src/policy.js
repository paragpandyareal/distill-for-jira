// Distill privacy rules. Pure functions, no Forge imports, so tests can call them directly.
// Added 27 Nov 2026 after an outside review showed the "0 emails" race result was script choice, not a guarantee.

// 1. Which Jira GET paths a script may call through atlassian.get. Everything else is refused.
//    Deliberately absent: /user, /users, /groups, /group, /role, /permissions (they list people or access rights).
export const ALLOWED_PATHS = [
  '/rest/api/3/issue/',
  '/rest/api/3/search',
  '/rest/api/3/project',
  '/rest/api/3/field',
  '/rest/api/3/status',
  '/rest/api/3/statuscategory',
  '/rest/api/3/priority',
  '/rest/api/3/issuetype',
  '/rest/api/3/issueLinkType',
  '/rest/api/3/resolution',
  '/rest/api/3/filter',
  '/rest/api/3/myself',
  '/rest/agile/1.0/board',
  '/rest/agile/1.0/sprint',
  '/rest/agile/1.0/epic',
];

// Sub-paths under allowed prefixes that list people or access (found in the 27 Nov re-review: project roles, watchers).
// Refused anywhere in the path. Emails would already be removed; this keeps "who is on what" out as well.
// v2.19 (red team S20): access-scheme paths under /project (permissionscheme, notificationscheme, securitylevel,
// issuesecuritylevelscheme) are refused by the start of the segment.
export const DENIED_PREFIXES = ['permission', 'notificationscheme', 'securitylevel', 'issuesecurity'];
export const DENIED_EXPAND = ['groups', 'applicationroles', 'sharedusers', 'subscriptions', 'sharepermissions', 'editpermissions', 'permissions', 'admins'];
export const DENIED_SEGMENTS = ['role', 'roles', 'roledetails', 'watchers', 'votes', 'permission', 'permissions', 'mypermissions', 'user', 'users', 'group', 'groups', 'members', 'actors'];

export function checkPath(path) {
  const refuse = (why) => { throw new Error(`atlassian.get refused ${JSON.stringify(redactText(String(path)).slice(0, 80))}: ${why}. Allowed paths start with: ${ALLOWED_PATHS.join(', ')}`); };
  if (typeof path !== 'string' || !path.startsWith('/')) refuse('not a path');
  if (path.length > 2000) refuse('path too long');
  // No encoded dots, slashes or backslashes, no "..", no backslashes: these are how path tricks hide.
  if (/%(2e|2f|5c|25)/i.test(path) || path.includes('..') || path.includes('\\')) refuse('encoded or relative path');
  // v2.22 (NEW-2): ! ~ ' ( ) are allowed raw because encodeURIComponent leaves them as they are, so JQL such as
  // summary ~ "x", status != Done or key in (A-1, A-2) works in a query. The decoded path part below still refuses them.
  if (!/^\/rest\/[\w\-./?=&,%:+ !~'()]*$/.test(path)) refuse('unexpected characters');
  // v2.19 (red team S17, R23, S40; review of bundle 2): Jira decodes %xx, so "%77atchers" is "watchers" and "%2Aall"
  // is "*all". The path and the query are split on the RAW "?" first, then each is decoded and checked.
  const rawPath = path.split('?')[0], rawQuery = path.slice(rawPath.length + 1);
  let bare, query;
  try { bare = decodeURIComponent(rawPath); query = decodeURIComponent(rawQuery.replace(/\+/g, ' ')); } catch { refuse('bad percent-encoding'); }
  // The path part keeps the strict character rule (an encoded "?" or "#" inside it is refused). The query may hold
  // JQL (quotes, brackets, !=, line breaks), as it could before, but no "*" and no other control characters.
  if (!/^\/rest\/[\w\-./:+ @,]*$/.test(bare)) refuse('unexpected characters once decoded');
  if (/[*\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(query)) refuse('unexpected characters once decoded');
  // "/rest/api/3/issue/" needs something after the slash; other entries match exactly or as a parent folder.
  const ok = ALLOWED_PATHS.some((p) => (p.endsWith('/') ? bare.startsWith(p) && bare.length > p.length : bare === p || bare.startsWith(p + '/')));
  if (!ok) refuse('not on the allowed list');
  // Trailing dots or spaces are ignored when comparing ("roles." is "roles").
  const seg = bare.split('/').find((s) => { const w = s.toLowerCase().replace(/[.\s]+$/, ''); return DENIED_SEGMENTS.includes(w) || DENIED_PREFIXES.some((p) => w.startsWith(p)); });
  if (seg) refuse(`lists people or access ("${seg}")`);
  // v2.19 (red team S18, S19): "expand" can add people or access lists to an allowed answer (my groups, a filter's
  // shared users, a project's permissions, a board's admins). Nested forms count too: "groups.items", "groups[0:10]".
  const expand = [...new URLSearchParams(rawQuery).entries()].filter(([k]) => k.trim().toLowerCase() === 'expand').flatMap(([, v]) => v.split(/[,\s]+/));
  const badExpand = expand.find((v) => DENIED_EXPAND.includes(v.split(/[.[]/)[0].trim().toLowerCase()));
  if (badExpand) refuse(`expand "${badExpand.trim()}" lists people or access`);
  return path;
}

// 2. Personal fields removed from every Jira response BEFORE it enters the sandbox.
//    displayName and accountId stay so scripts can still group work by person.
export const STRIP_KEYS = new Set(['emailAddress', 'avatarUrls', 'timeZone', 'locale']);

// v2.21 (red team S37): a loop with its own stack, so a response nested thousands deep cannot overflow the stack.
export function dietResponse(value, counter = { stripped: 0 }) {
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) { for (const x of v) stack.push(x); continue; }
    if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) {
        if (STRIP_KEYS.has(k)) { delete v[k]; counter.stripped++; }
        else stack.push(v[k]);
      }
    }
  }
  return value;
}

// v2.21 (red team S37): a RESULT nested deeper than this is cut there (no real answer comes close), so the privacy
// and trap-text passes below can never overflow the stack. The cut part is replaced, never passed through unchecked.
export const MAX_DEPTH = 500;
export const TOO_DEEP = '[cut: nested more than 500 levels deep]';

// 3. Last line of defence on the way OUT: any email address in the result, error or call messages
//    (for example typed into a ticket description) is replaced before it reaches the AI.
export const EMAIL_MASK = '[email hidden]';

// v2.20 (red team S07/R03, S30; review 1 of bundles 3+4). The old single pattern took time that grew with the
// SQUARE of a long run of letters (300,000 characters: about 45 s, outside the time limit). Now: find each "@" form,
// then walk back over address characters and forward over domain characters. Each walk stops at the next "@" (or
// the end of the previous address), so the time grows only in a straight line, with no length limit (an address the
// old pattern hid is never left visible). Also caught now: accented Latin letters, a full-width ＠ or ．, invisible
// zero-width characters inside the address, "&#64;" / "&#x40;", and a quoted name ("bob smith"@corp.example).
// Letters are Latin script only, so Chinese or Japanese text around an address (no spaces) is not swallowed.
const AT = /@|＠|&#0*64;|&#x0*40;/gi;
// Invisible characters allowed inside an address (review 2 of bundle 5 added soft hyphen, direction marks and
// controls, variation selector, combining grapheme joiner, Mongolian vowel separator: they also hid an address).
const ZW = '\u00ad\u034f\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufe0f\ufeff';
const LAT = '\\p{Script=Latin}0-9';
const LET = '\\p{Script=Latin}';
const INVISIBLE = new RegExp(`[${ZW}]`, 'u');
const LOCAL = new RegExp(`[${LAT}._%+\\-${ZW}]`, 'u');
const DOMAIN_CHAR = new RegExp(`[${LAT}\\-.．${ZW}]`, 'u');
// Longest valid domain at the start of the text after the @ (labels, dots, a final label with 2+ letters).
const DOMAIN = new RegExp(`^[${LAT}\\-${ZW}]+(?:[.．][${LAT}\\-${ZW}]+)*[.．][${LET}${ZW}]*${LET}[${LET}${ZW}]*${LET}[${LET}${ZW}]*`, 'u');
// A quoted name counts only if it looks like one: starts the text or follows a space or < ( : , ; and has no
// space at either end ("ok" and then "@bob.jones" is not an address).
function quotedStart(s, at, last) {
  const q = s.lastIndexOf('"', at - 2);
  if (q < last || at - q > 66) return -1;
  const inner = s.slice(q + 1, at - 1);
  if (!inner || /^\s|\s$|"/.test(inner)) return -1;
  return q === 0 || /[\s<(:,;]/.test(s[q - 1]) ? q : -1;
}

export function redactText(s, counter = { redacted: 0 }) {
  s = String(s);
  // v2.21 (review of bundle 5): invisible tag characters are removed FIRST, so "bob<tag>@corp.com" cannot slip past
  // here and become a readable address once they are removed later.
  if (s.includes('\uDB40')) s = s.replace(TAGS, () => { counter.tagsRemoved = (counter.tagsRemoved || 0) + 1; return ''; });
  if (!/[@＠]|&#/.test(s)) return s; // nothing that could be an address
  let out = '', last = 0, m;
  AT.lastIndex = 0;
  while ((m = AT.exec(s))) {
    const at = m.index, atEnd = at + m[0].length;
    let a = at;
    if (s[at - 1] === '"') { const q = quotedStart(s, at, last); if (q >= 0) a = q; }
    if (a === at) while (a > last && LOCAL.test(s[a - 1])) a--;
    // The name before the @ needs at least one VISIBLE character (review 3 of bundle 5: an emoji's invisible U+FE0F or
    // a direction mark right before "@handle" is not an address).
    while (a < at && INVISIBLE.test(s[a])) a++;
    if (a === at) continue;
    let b = atEnd;
    while (b < s.length && DOMAIN_CHAR.test(s[b])) b++;
    const d = DOMAIN.exec(s.slice(atEnd, b));
    if (!d) continue;
    let end = atEnd + d[0].length;
    while (end > atEnd && INVISIBLE.test(s[end - 1])) end--; // invisible marks after the address stay in the text
    out += s.slice(last, a) + EMAIL_MASK; counter.redacted++;
    last = end; AT.lastIndex = last;
  }
  return out + s.slice(last);
}

export function redactValue(value, counter = { redacted: 0 }, depth = 0) {
  if (typeof value === 'string') return redactText(value, counter);
  if (depth > MAX_DEPTH && value && typeof value === 'object') return TOO_DEEP;
  if (Array.isArray(value)) return value.map((v) => redactValue(v, counter, depth + 1));
  if (value && typeof value === 'object') {
    const out = Object.create(null); // a key named __proto__ stays plain data
    for (const [k, v] of Object.entries(value)) out[redactText(k, counter)] = redactValue(v, counter, depth + 1);
    return out;
  }
  return value;
}

// Trap-text defence: replace sentences that read like orders to an AI in every string of a value (keys included).
import { flagInstructions } from './docs.js';
// v2.21 (red team S32): Unicode "tag" characters (U+E0000 to U+E007F) are invisible and can spell out a hidden
// instruction that the AI still reads. They are removed from everything sent back (counted, only shown when > 0).
// (They also appear inside a few regional flag emoji, which then show as a plain black flag.)
const TAGS = /[\u{E0000}-\u{E007F}]/gu;
export function guardText(s, counter = { flagged: 0 }) {
  let str = String(s ?? '');
  if (str.includes('\uDB40')) str = str.replace(TAGS, () => { counter.tagsRemoved = (counter.tagsRemoved || 0) + 1; return ''; });
  const w = flagInstructions(str);
  counter.flagged += w.flagged;
  return w.text;
}
export function guardValue(value, counter = { flagged: 0 }, depth = 0) {
  if (typeof value === 'string') return guardText(value, counter);
  if (depth > MAX_DEPTH && value && typeof value === 'object') return TOO_DEEP;
  if (Array.isArray(value)) return value.map((v) => guardValue(v, counter, depth + 1));
  if (value && typeof value === 'object') {
    const out = Object.create(null); // a key named __proto__ stays plain data
    for (const [k, v] of Object.entries(value)) {
      // Two keys can end up the same after marking; number later ones so no value is ever overwritten.
      let key = guardText(k, counter);
      if (key in out) { let n = 2; while (`${key} (${n})` in out) n++; key = `${key} (${n})`; }
      out[key] = guardValue(v, counter, depth + 1);
    }
    return out;
  }
  return value;
}
