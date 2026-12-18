// Scores the race from the racers' own transcripts. Nothing is typed in by hand.
// Usage: node score-race.js <subagents dir>
const fs = require('fs');
const path = require('path');
const key = JSON.parse(fs.readFileSync(path.join(__dirname, 'answer-key.json'), 'utf8').replace(/^﻿/, ''));

const sortKeys = (a) => [...a].sort((x, y) => +x.split('-')[1] - +y.split('-')[1]);
const sameSet = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const norm = (o) => JSON.stringify(o, Object.keys(o).sort());
const deepSorted = (o) => Array.isArray(o) ? o.map(deepSorted) : o && typeof o === 'object'
  ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, deepSorted(o[k])])) : o;
const eq = (a, b) => JSON.stringify(deepSorted(a)) === JSON.stringify(deepSorted(b));
const dropZero = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== 0));

const graders = {
  T1: (a) => eq(a, key.T1_KAN42),
  T2: (a) => sameSet(a, key.T2_openHighestBugs),
  T3: (a) => eq(Object.fromEntries(Object.entries(a).map(([t, s]) => [t, dropZero(s)])), key.T3_openByTeamAndStatus),
  T4: (a) => sameSet(a, key.T4_openBugsNoPR),
  T5: (a) => eq(a.map((x) => ({ key: x.key, team: x.team, daysLate: x.daysLate })).sort((x, y) => x.key.localeCompare(y.key)),
              key.T5_overdueNotDone.map((x) => ({ key: x.key, team: x.team, daysLate: x.daysLate })).sort((x, y) => x.key.localeCompare(y.key))),
  T6: (a) => eq(a.map((x) => ({ epic: x.epic, children: x.children, pctDone: x.pctDone })).sort((x, y) => x.epic.localeCompare(y.epic)),
              key.T6_epics.map((x) => ({ epic: x.epic, children: x.children, pctDone: x.pctDone })).sort((x, y) => x.epic.localeCompare(y.epic))),
  T7: (a) => eq(a.map((x) => ({ key: x.key, blockedBy: sortKeys(x.blockedBy) })).sort((x, y) => x.key.localeCompare(y.key)),
              key.T7_openBlockedByOpen.map((x) => ({ key: x.key, blockedBy: sortKeys(x.blockedBy) })).sort((x, y) => x.key.localeCompare(y.key))),
  T8: (a) => sameSet(a, key.T8_openSecurityHighUnassigned),
  T9: (a) => eq(dropZero(a), key.T9_parag_open_byPriority),
  T10: (a) => sameSet(a, key.T10_mentionsSafariOrIOS),
  T11: (a) => sameSet(a, key.T11_inProgressNoComments),
  T12: (a) => a.total === key.meta.totalIssues && eq(dropZero(a.byType), key.T12_totals.byType)
              && eq(dropZero(a.byStatus), key.T12_totals.byStatus) && eq(dropZero(a.byPriority), key.T12_totals.byPriority),
  // 28 Nov: short month names accepted ("3 Mar 2027" is right; an independent truth check found RETEST6 Rovo S2 #2 wrongly failed).
  S2: (a) => /\b3(rd)? Mar(ch|\.)? 2027|\bMar(ch|\.)? 3(rd)?,? 2027|2027-03-03/i.test(JSON.stringify(a)) && /Priya/.test(a.owner || '') && S2_DUE.test(a.due || ''),
};

// Measures one transcript. tagRe picks which runs count (race rounds by default; score-retest.js passes its own).
// Price ratios per token, relative to the model's base input price, for the cost-weighted line (a SECONDARY measure;
// verdicts stay on total tokens). Source: Anthropic pricing, https://platform.claude.com/docs/en/about-claude/pricing
// (Claude Haiku 5.5: $0.10 input / $0.50 output per million tokens for prompts up to 100K tokens; cache write 1.25x
// base input for the 5-minute cache, 2x for the 1-hour cache; cache read 0.1x). Checked 27 Nov 2026.
// A run gets costUnits = null (not guessed) if any turn used another model, a prompt over 100K tokens (higher price
// tier), or a usage entry that is not a plain message (for example an advisor call billed at another model's price).
const PRICE = { 'claude-haiku-5-5': { input: 1, cacheWrite5m: 1.25, cacheWrite1h: 2, cacheRead: 0.1, output: 5, maxPrompt: 100000 } };
function turnCost(msg) {
  const p = PRICE[msg.model], u = msg.usage;
  if (!p) return null;
  const prompt = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  if (prompt > p.maxPrompt) return null;
  if ((u.iterations || []).some((it) => it.type !== 'message')) return null;
  const cc = u.cache_creation || {};
  const w1h = cc.ephemeral_1h_input_tokens || 0, w5m = (u.cache_creation_input_tokens || 0) - w1h;
  return (u.input_tokens || 0) * p.input + w5m * p.cacheWrite5m + w1h * p.cacheWrite1h + (u.cache_read_input_tokens || 0) * p.cacheRead + (u.output_tokens || 0) * p.output;
}

// The S2 due date as the grader accepts it (also used by score-retest.js to find it in Rovo's results).
const S2_DUE = /15(th)? Jan(uary|\.)? 2027|Jan(uary|\.)? 15(th)?,? 2027|2027-01-15/i;
function measureFile(dir, f, tagRe = /\[RACE(\d*) (\w+) (rovo|distill)\]/) {
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const first = lines.find((e) => e.type === 'user' && e.message);
  const firstText = JSON.stringify(first && first.message.content || '');
  const m = tagRe.exec(firstText);
  if (!m) return null;
  const [, roundNo, task, side, runNo] = m; const round = Number(roundNo || 1);
  const seen = new Set(), seenUse = new Set(), seenRes = new Set();
  let inTok = 0, cacheW = 0, cacheR = 0, outTok = 0, turns = 0, toolCalls = 0, resultChars = 0, emails = 0, innerJira = 0, callLimitHits = 0;
  // Context size per turn. The first turn is the fixed base (instructions + tool list) every turn re-reads;
  // carriedTokens = context beyond that base, summed over EVERY turn, plus output. A result is counted once per later
  // turn, so this still grows with turn count (real cost: cache reads are billed). netNewTokens counts each piece once:
  // (last turn's context - first turn's context) + all output tokens. That is the turn-free figure.
  let baseContext = null, addedTokens = 0, lastContext = 0, costUnits = 0;
  const toolNames = {};
  let lastText = '';
  for (const e of lines) {
    const msg = e.message;
    if (e.type === 'assistant' && msg && msg.usage && !seen.has(msg.id)) {
      seen.add(msg.id); turns++;
      const c = turnCost(msg); costUnits = costUnits === null || c === null ? null : costUnits + c;
      inTok += msg.usage.input_tokens || 0; cacheW += msg.usage.cache_creation_input_tokens || 0;
      cacheR += msg.usage.cache_read_input_tokens || 0; outTok += msg.usage.output_tokens || 0;
      const ctxNow = (msg.usage.input_tokens || 0) + (msg.usage.cache_creation_input_tokens || 0) + (msg.usage.cache_read_input_tokens || 0);
      if (baseContext === null) baseContext = ctxNow;
      addedTokens += Math.max(0, ctxNow - baseContext) + (msg.usage.output_tokens || 0);
      lastContext = ctxNow;
    }
    if (msg && Array.isArray(msg.content)) for (const b of msg.content) {
      // Count each call and each result once, by its unique id (log lines can repeat a block).
      if (b.type === 'tool_use' && !seenUse.has(b.id)) { seenUse.add(b.id); toolCalls++; toolNames[b.name] = (toolNames[b.name] || 0) + 1; }
      if (b.type === 'tool_result' && !seenRes.has(b.tool_use_id)) {
        seenRes.add(b.tool_use_id);
        const t = Array.isArray(b.content) ? b.content.map((x) => x.text || '').join('') : String(b.content || '');
        resultChars += t.length;
        // Jira requests a Distill script made inside Atlassian (its result stats), so a sceptic can see Distill's fan-out.
        const jr = /jiraRequests\W{1,4}(\d+)/.exec(t); if (jr) innerJira += Number(jr[1]);
        if (/Call limit reached/.test(t)) callLimitHits++; // a Distill script hit its 100-calls-per-run cap
        emails += (t.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || []).length;
      }
      if (e.type === 'assistant' && b.type === 'text') lastText = b.text;
    }
  }
  const ts = lines.map((e) => Date.parse(e.timestamp)).filter(Boolean);
  const am = /ANSWER:\s*([\s\S]*)$/.exec(lastText);
  let answer = null, correct = false;
  try { answer = JSON.parse(am[1].trim().split('\n')[0]); correct = !!graders[task](answer); } catch { correct = false; }
  const offSide = Object.keys(toolNames).filter((n) => n !== 'ToolSearch' && !(side === 'rovo' ? /claude_ai_Atlassian_MCP|rovo-direct/ : /distill-spike/).test(n));
  return { round, task, side, ...(runNo ? { run: Number(runNo) } : {}), correct, totalTokens: inTok + cacheW + cacheR + outTok, uncachedIn: inTok + cacheW, outTok, turns,
    toolCalls, jiraCalls: toolCalls - ['ToolSearch', 'Read', 'Grep', 'Glob', 'Bash'].reduce((a, n) => a + (toolNames[n] || 0), 0),
    fileCalls: ['Read', 'Grep', 'Glob', 'Bash'].reduce((a, n) => a + (toolNames[n] || 0), 0), innerJira, callLimitHits, resultChars, emails, secs: Math.round((Math.max(...ts) - Math.min(...ts)) / 100) / 10,
    offSide: offSide.join(',') || '-', baseContext, carriedTokens: addedTokens, netNewTokens: lastContext - baseContext + outTok,
    costUnits: costUnits === null ? null : Math.round(costUnits), file: f };
}

module.exports = { measureFile, graders, PRICE, S2_DUE };
if (require.main === module) {
const dir = process.argv[2];
const rows = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => measureFile(dir, f)).filter(Boolean);
rows.sort((a, b) => a.round - b.round || a.task.localeCompare(b.task, undefined, { numeric: true }) || a.side.localeCompare(b.side));
fs.writeFileSync(path.join(__dirname, 'race-results.json'), JSON.stringify(rows, null, 2));
console.log('rd task side    ok  totalTok  uncachedIn  out  turns calls jiraCalls resultChars emails secs offSide');
for (const r of rows) console.log([String(r.round).padEnd(2), r.task.padEnd(4), r.side.padEnd(7), r.correct ? 'YES' : 'NO ', String(r.totalTokens).padStart(8), String(r.uncachedIn).padStart(10), String(r.outTok).padStart(5), String(r.turns).padStart(5), String(r.toolCalls).padStart(5), String(r.jiraCalls).padStart(9), String(r.resultChars).padStart(11), String(r.emails).padStart(6), String(r.secs).padStart(5), r.offSide].join(' '));
}
