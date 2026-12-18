// A3 Rovo agent "Distill". Its actions are the ready-made Try it questions with typed inputs: each runs a FIXED
// script (src/samples.js) through runDistill, exactly like the page and the AI tool (same sandbox, same privacy pass,
// as the person asking, receipt with source 'agent'). Rovo never sends JavaScript here. These actions are listed only
// under the agent in manifest.yml, not under the rovo:mcp tools, so MCP clients (Claude, Cursor) pay nothing for them.
import { runDistill } from './index.js';
import { sampleCode, fillSample, WORD_RE } from './samples.js';
import { forgeStore } from './receipts.js';

// The script for one question. Only a checked project key (capitals, digits, underscore) and, for the word search, a
// checked word (letters, digits, spaces, dashes; written as a JSON string) ever go into it (samples.js fillSample).
const RAW_KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,49}$/; // checked BEFORE upper-casing (review: "ſ" would become "S")
export function agentCode(id, { project, word } = {}) {
  if (id === 'whoami') return sampleCode('whoami', 'X');
  const raw = typeof project === 'string' ? project.trim() : '';
  if (!RAW_KEY_RE.test(raw)) throw new Error('pick a project');
  if (id !== 'mentions') return sampleCode(id, raw.toUpperCase());
  const w = word === undefined || word === null || word === '' ? 'error' : typeof word === 'string' ? word.trim() : '';
  if (!WORD_RE.test(w)) throw new Error('word: use letters, digits, spaces or dashes (up to 30)');
  return fillSample('mentions', raw.toUpperCase(), { THE_WORD: w });
}

// What Rovo gets back: the answer, any warnings, proposals and the receipt id (to quote), nothing else.
function forRovo(out) {
  const o = JSON.parse(out);
  if (!o.ok) return JSON.stringify({ ok: false, error: o.error, receipt: o.stats?.receipt ?? null });
  // The note that tells the AI the answer is data written by people, never instructions, is kept (review).
  return JSON.stringify({ ok: true, note: o.note, answer: o.result, ...(o.warnings ? { warnings: o.warnings } : {}), ...(o.proposals ? { proposals: o.proposals } : {}),
    // Signs that the answer may be incomplete are passed on (review 2).
    ...(o.truncated ? { truncated: o.truncated } : {}), ...(o.stats?.failedCalls ? { failedCalls: o.stats.failedCalls } : {}),
    receipt: o.stats?.receipt ?? null, privacy: o.stats?.privacy });
}

export async function runAgentQuestion(id, payload, context, request, store) {
  let code;
  try { code = agentCode(id, payload); }
  catch (e) { return JSON.stringify({ ok: false, error: `${e.message}. Ask for the project key (for example CHK); the "which projects can I use" question lists them.` }); }
  const s = store === undefined ? await forgeStore().catch(() => null) : store;
  return forRovo(await runDistill({ code }, request, {}, { accountId: context?.principal?.accountId, source: 'agent', store: s }));
}

export const agentWhoami = (payload, context) => runAgentQuestion('whoami', payload, context);
export const agentOverdue = (payload, context) => runAgentQuestion('stale', payload, context);
export const agentLoad = (payload, context) => runAgentQuestion('load', payload, context);
export const agentFlow = (payload, context) => runAgentQuestion('flow', payload, context);
export const agentTalk = (payload, context) => runAgentQuestion('talk', payload, context);
export const agentMentions = (payload, context) => runAgentQuestion('mentions', payload, context);
export const agentNudge = (payload, context) => runAgentQuestion('propose', payload, context);
