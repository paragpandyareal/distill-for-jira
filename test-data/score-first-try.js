// S3 in CODE-MODE-WEAKNESSES.md: "Code Mode depends on the model writing correct code". How often does the AI's script
// fail, on the first try and overall, and how often does it then retry? Rovo's failed calls are counted the same way so
// the two can be compared. Every number comes from the racers' own transcripts; nothing is typed in by hand.
//
// What counts (fixed before the first count, 28 Nov evening):
// - A race run is a transcript whose first message carries a race tag: [RACE T1 rovo], [RACE2 ...], [RETESTn T1 rovo #1].
//   Untagged transcripts (helpers, data seeding) are skipped.
// - A Distill script is a call to distill-run (or distill-execute, its earlier name). It FAILED if the result says
//   ok:false or the AI app marked the result as an error. The kind comes from the error text (call limit, time limit,
//   memory, script error, result too big, wrong tool input, other).
// - A Rovo call is any call to an Atlassian Rovo tool (claude.ai connector or the direct server), not ToolSearch. It
//   FAILED if the result is {"error":true...}, an input validation error, or marked as an error by the AI app.
// - Separately, "too big for the AI app": the app refused a result as too large and saved it to a file. That is the host
//   limit, not a mistake in the call, so it is reported on its own line and not as a failure.
// - First try = the first script (Distill) or the first Rovo call (Rovo) of the run. A retry = any further call of the
//   same kind after a failed one.
// Usage: node test-data/score-first-try.js [evidence dir]  -> test-data/first-try-results.json and docs/evidence/FIRST-TRY-REPORT.md
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const evidence = process.argv[2] || process.env.EVIDENCE_DIR || path.join(root, 'evidence');
const FOLDERS = ['subagents', 'print-mode', 'print-mode-retest6', 'print-mode-retest7', 'print-mode-retest8', 'print-mode-retest9'];
const TAG = /\[(RACE\d*|RETEST\d+) (\w+) (rovo|distill)(?: #(\d+))?\]/;
const isDistill = (n) => /distill-(run|execute)/.test(n);
const isRovo = (n) => /^mcp__(claude_ai_Atlassian_MCP|rovo-direct)__/.test(n);
const textOf = (b) => (Array.isArray(b.content) ? b.content.map((x) => x.text || '').join('') : String(b.content || ''));
// Claude Code's two ways of saying a tool result was too large and was saved to a file (cold review, 28 Nov).
const tooBig = (t) => /exceeds maximum allowed tokens|Output too large/.test(t);

// A Distill result is JSON {"content":"<JSON with ok, error, ...>"}; older ones may be the inner JSON alone.
function distillOutcome(b) {
  const t = textOf(b);
  if (tooBig(t)) return { ok: true, tooBig: true };
  let inner = null;
  try { const o = JSON.parse(t); inner = typeof o.content === 'string' ? JSON.parse(o.content) : o; } catch { /* not JSON */ }
  const ok = inner && typeof inner.ok === 'boolean' ? inner.ok : !(b.is_error || /ok\W{1,4}false/.test(t));
  // Distill's own size cap: the script ran, but its answer was cut and replaced by a preview and a "Result too big" hint
  // (top-level truncated:true). Not a failure, but the AI must notice it, so it is counted on its own line (Rovo-side
  // sceptic, 28 Nov: the same kind of event as Rovo's "too big for the AI app").
  if (ok && !b.is_error) return inner && inner.truncated === true ? { ok: true, cut: true } : { ok: true };
  const err = String((inner && inner.error) || t);
  const kind = /Call limit reached/i.test(err) ? 'call limit' : /time ?limit|timed out|timeout|interrupted/i.test(err) ? 'time limit'
    : /memory/i.test(err) ? 'memory' : /too (big|large)|result limit|resultLimit/i.test(err) ? 'result too big'
      : /Input validation error|Invalid arguments/i.test(err) ? 'wrong tool input'
        : /SyntaxError|ReferenceError|TypeError|RangeError|is not a function|not defined|Unexpected token|Jira (said|returned)|HTTP \d{3}|\b4\d\d\b/i.test(err) ? 'script error' : 'other';
  return { ok: false, kind, error: err.replace(/\s+/g, ' ').slice(0, 160) };
}
function rovoOutcome(b) {
  const t = textOf(b);
  if (tooBig(t)) return { ok: true, tooBig: true };
  const failed = b.is_error || /^\s*\{\s*"error"\s*:\s*true/.test(t) || /Input validation error/.test(t);
  if (!failed) return { ok: true };
  const kind = /Input validation error|Invalid arguments/i.test(t) ? 'wrong tool input' : /JQL/i.test(t) ? 'bad JQL' : 'other';
  return { ok: false, kind, error: t.replace(/\s+/g, ' ').slice(0, 160) };
}

const runs = [];
for (const folder of FOLDERS) {
  const dir = path.join(evidence, 'transcripts', folder);
  // A missing folder would silently shrink every count (cold review), so stop instead.
  if (!fs.existsSync(dir)) { console.error(`missing transcript folder: ${dir}`); process.exit(1); }
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const first = lines.find((e) => e.type === 'user' && e.message);
    const m = TAG.exec(JSON.stringify((first && first.message.content) || ''));
    if (!m) continue;
    const [, round, task, side, runNo] = m;
    const uses = new Map(), seenRes = new Set(), calls = [];
    for (const e of lines) {
      const c = e.message && e.message.content;
      if (!Array.isArray(c)) continue;
      for (const b of c) {
        if (b.type === 'tool_use' && !uses.has(b.id)) uses.set(b.id, b.name);
        if (b.type === 'tool_result' && !seenRes.has(b.tool_use_id)) {
          seenRes.add(b.tool_use_id);
          const name = uses.get(b.tool_use_id) || '';
          if (isDistill(name)) calls.push({ ...distillOutcome(b), who: 'distill' });
          else if (isRovo(name)) calls.push({ ...rovoOutcome(b), who: 'rovo', tool: name.split('__').pop() });
        }
      }
    }
    const mine = calls.filter((x) => x.who === side);
    const firstFail = mine.findIndex((x) => !x.ok);
    runs.push({ file: `${folder}/${f.replace(/\.jsonl$/, '')}`, round: round === 'RACE' ? 'RACE1' : round, task, side, run: runNo ? Number(runNo) : 1,
      calls: mine.length, failed: mine.filter((x) => !x.ok).length, firstTryFailed: mine.length ? !mine[0].ok : null,
      retriesAfterFail: firstFail < 0 ? 0 : mine.length - firstFail - 1, endedOk: mine.length ? mine[mine.length - 1].ok : null,
      tooBig: mine.filter((x) => x.tooBig).length, cut: mine.filter((x) => x.cut).length, firstCut: mine.length ? !!mine[0].cut : false, failures: mine.filter((x) => !x.ok).map(({ kind, error, tool }) => ({ kind, tool, error })) });
  }
}
if (!runs.length) { console.error('no race runs found'); process.exit(1); }
const ORD = (r) => (r.startsWith('RACE') ? Number(r.slice(4)) : 10 + Number(r.slice(6)));
runs.sort((a, b) => ORD(a.round) - ORD(b.round) || a.task.localeCompare(b.task, 'en', { numeric: true }) || a.side.localeCompare(b.side) || a.run - b.run || a.file.localeCompare(b.file));
fs.writeFileSync(path.join(__dirname, 'first-try-results.json'), JSON.stringify(runs, null, 2) + '\n');

// ---------- report ----------
const pctS = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');
const sumUp = (xs) => {
  const withCalls = xs.filter((x) => x.calls > 0), calls = xs.reduce((a, x) => a + x.calls, 0), failed = xs.reduce((a, x) => a + x.failed, 0);
  const firstFailed = withCalls.filter((x) => x.firstTryFailed).length, anyFail = withCalls.filter((x) => x.failed > 0).length;
  return { runs: xs.length, runsWithCalls: withCalls.length, calls, failed, firstFailed, anyFail,
    recovered: withCalls.filter((x) => x.failed > 0 && x.endedOk).length, tooBig: xs.reduce((a, x) => a + x.tooBig, 0),
    tooBigRuns: xs.filter((x) => x.tooBig > 0).length, cut: xs.reduce((a, x) => a + x.cut, 0), cutRuns: xs.filter((x) => x.cut > 0).length,
    firstCut: xs.filter((x) => x.firstCut).length,
    // Cost of a failure (Rovo-side sceptic): calls per run in runs that failed, against all runs of that side.
    callsPerRun: withCalls.length ? Math.round((10 * calls) / withCalls.length) / 10 : 0,
    callsPerFailedRun: anyFail ? Math.round((10 * withCalls.filter((x) => x.failed > 0).reduce((a, x) => a + x.calls, 0)) / anyFail) / 10 : 0 };
};
const rounds = [...new Set(runs.map((r) => r.round))];
const row = (label, xs) => { const s = sumUp(xs); return `| ${label} | ${s.runsWithCalls} | ${s.firstFailed} (${pctS(s.firstFailed, s.runsWithCalls)}) | ${s.anyFail} (${pctS(s.anyFail, s.runsWithCalls)}) | ${s.recovered} of ${s.anyFail} | ${s.callsPerRun} / ${s.anyFail ? s.callsPerFailedRun : '-'} | ${s.tooBigRuns} (${s.tooBig} result${s.tooBig === 1 ? "" : "s"}) | ${s.cutRuns} (${s.cut} result${s.cut === 1 ? "" : "s"}) | ${s.calls} | ${s.failed} |`; };
const head = '| | Runs with a call | First try failed | Runs with any failure | Failed runs that ended on a good call | Calls per run: all runs / runs with a failure | Runs with a result too big for the AI app (saved to file) | Runs with a result cut by Distill\'s size cap | Calls | Failed calls |\n|---|---|---|---|---|---|---|---|---|---|';
const SD = sumUp(runs.filter((r) => r.side === 'distill')), SR = sumUp(runs.filter((r) => r.side === 'rovo'));
const kindsOf = (side) => { const k = {}; for (const r of runs.filter((x) => x.side === side)) for (const f of r.failures) k[f.kind] = (k[f.kind] || 0) + 1; return k; };
const qsOf = (side) => [...new Set(runs.filter((r) => r.side === side && r.failed).map((r) => r.task))];
const capN = (() => { for (const r of runs) for (const f of r.failures) { const m = /\((\d+) calls per run\)/.exec(f.error); if (m) return Number(m[1]); } return null; })();
const kText = (side) => Object.entries(kindsOf(side)).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
let md = '# How often the first try fails (S3), generated by test-data/score-first-try.js from the race transcripts\n\n';
const KIND = { 'call limit': "stopped by Distill's request limit", 'bad JQL': 'search query Jira rejected', 'wrong tool input': 'tool input in the wrong form' };
const kPlain = (side) => Object.entries(kindsOf(side)).map(([k2, n]) => `${KIND[k2] || k2}: ${n}`).join('; ') || 'none';
md += '## Summary (computed)\n\n'
  + `- Across ${SD.runs} runs a side in all race rounds, the AI's first Distill script failed in ${SD.firstFailed} runs and its first Rovo call in ${SR.firstFailed}. Runs with any failure: Distill ${SD.anyFail}, Rovo ${SR.anyFail}. ${SD.recovered === SD.anyFail && SR.recovered === SR.anyFail ? 'Every failing run recovered and ended on a good call.' : 'Not every failing run recovered (see below).'}
`
  + `- The failures differ in kind, so the counts are not the same thing. Distill: ${kPlain('distill')} (${qsOf('distill').join(', ') || 'none'}). Rovo: ${kPlain('rovo')} (${qsOf('rovo').join(', ') || 'none'}).${kindsOf('distill')['script error'] ? '' : " By the scorer's kinds, no Distill script failed with a syntax or runtime error."}${capN ? ` Distill's own ${capN}-request limit stopped those scripts.` : ''}
`
  + `- Recovery: Distill runs with a failure used ${SD.callsPerFailedRun} scripts on average, against ${SD.callsPerRun} across all Distill runs${qsOf('distill').length === 1 ? ` (all on ${qsOf('distill')[0]}, a heavy question)` : ''}; Rovo runs with a failure used ${SR.callsPerFailedRun} calls, against ${SR.callsPerRun}.
`
  + `- Not counted as failures, but real friction on both sides: in ${SR.tooBigRuns} Rovo runs a result was too big for the AI app and saved to a file (${SR.tooBig} results; Distill runs: ${SD.tooBigRuns}), and in ${SD.cutRuns} Distill runs Distill cut a script's answer at its own size cap (${SD.cut} results, ${SD.firstCut} of them the first script; Rovo runs: ${SR.cutRuns}).

`;
md += 'Distill: one "call" is one script the AI wrote and ran (distill-run). Rovo: one "call" is one call to a Rovo tool (search, get issue, comments...). '
  + 'Failed = the result said ok:false (Distill) or was an error (Rovo). "Too big for the AI app" is Claude Code refusing a large result and saving it to a file; '
  + 'it is the host limit, not a wrong call, so it is not counted as a failure. The two sides are not like for like: a Distill script does many Jira requests '
  + 'in one call, a Rovo call does one, so per-call rates favour neither side cleanly; per-run rates ("first try failed", "runs with any failure") are the fairer comparison. '
  + 'A script that ran but gave a wrong answer is not a failure here; right answers are scored in each round\'s own report.\n\n';
for (const side of ['distill', 'rovo']) {
  md += `## ${side === 'distill' ? 'Distill (scripts)' : 'Rovo (tool calls)'}\n\n${head}\n`;
  for (const rd of rounds) md += row(rd, runs.filter((r) => r.round === rd && r.side === side)) + '\n';
  md += row('**All rounds**', runs.filter((r) => r.side === side)) + '\n\n';
}
const byQ = (side) => { const q = {}; for (const r of runs.filter((x) => x.side === side && x.failed)) q[r.task] = (q[r.task] || 0) + 1; return q; };
md += '## Runs with a failure, by question (all rounds)\n\n| Question | Distill | Rovo |\n|---|---|---|\n';
for (const t of [...new Set([...Object.keys(byQ('distill')), ...Object.keys(byQ('rovo'))])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) md += `| ${t} | ${byQ('distill')[t] || 0} | ${byQ('rovo')[t] || 0} |\n`;
md += '\n';
const kinds = (side) => { const k = {}; for (const r of runs.filter((x) => x.side === side)) for (const f of r.failures) k[f.kind] = (k[f.kind] || 0) + 1; return k; };
md += '## Kinds of failure (all rounds)\n\n| Kind | Distill | Rovo |\n|---|---|---|\n';
const allK = [...new Set([...Object.keys(kinds('distill')), ...Object.keys(kinds('rovo'))])].sort();
for (const k of allK) md += `| ${k} | ${kinds('distill')[k] || 0} | ${kinds('rovo')[k] || 0} |\n`;
md += '\n## Every failed call\n\n| Round | Question | Side | Run | Transcript | Kind | Error (start) |\n|---|---|---|---|---|---|---|\n';
for (const r of runs) for (const f of r.failures) md += `| ${r.round} | ${r.task} | ${r.side} | ${r.run} | ${r.file} | ${f.kind}${f.tool ? ` (${f.tool})` : ''} | ${f.error.replace(/\|/g, '/')} |\n`;
const unended = runs.filter((r) => r.failed > 0 && !r.endedOk);
md += `\n## Runs whose last call failed\n\n${unended.length ? unended.map((r) => `- ${r.round} ${r.task} ${r.side} #${r.run} (${r.file})`).join('\n') : 'None.'}\n`;
fs.writeFileSync(path.join(root, 'docs', 'evidence', 'FIRST-TRY-REPORT.md'), md);
console.log(JSON.stringify({ distill: sumUp(runs.filter((r) => r.side === 'distill')), rovo: sumUp(runs.filter((r) => r.side === 'rovo')) }));
