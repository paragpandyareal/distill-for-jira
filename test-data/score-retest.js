// Scores the retests of T1 and S2 from the racers' own transcripts. Nothing is typed in by hand.
// Usage: node score-retest.js <subagents dir> [round]
//   round 1 (default): quick-win retest, 27 Nov -> retest-results.json and docs/evidence/RETEST-REPORT.md (Rovo racer had no guide)
//   round 2: fair retest, 27 Nov -> retest2-results.json and docs/evidence/RETEST2-REPORT.md (both racers had an equal guide)
// Runs are tagged "[RETEST1 T1 distill #2]": retest round, task, side, run number.
const fs = require('fs');
const path = require('path');
const { measureFile, PRICE, S2_DUE } = require('./score-race.js');
const dir = process.argv[2];
const ROUND = Number(process.argv[3] || 1);
const TAG = /\[RETEST(\d+) (\w+) (rovo|distill) #(\d+)\]/;
const all = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => measureFile(dir, f, TAG)).filter(Boolean)
  .sort((a, b) => a.round - b.round || a.task.localeCompare(b.task) || a.side.localeCompare(b.side) || a.run - b.run);
const rows = all.filter((r) => r.round === ROUND);
fs.writeFileSync(path.join(__dirname, ROUND === 1 ? 'retest-results.json' : `retest${ROUND}-results.json`), JSON.stringify(rows, null, 2));

const race = JSON.parse(fs.readFileSync(path.join(__dirname, 'race-results.json'), 'utf8'));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const pct = (d, r) => (r ? Math.round(100 * (1 - d / r)) : 0);
const fmt = (n) => n.toLocaleString('en-US');
const NAMES = { T1: 'Single ticket lookup', S2: 'Facts from a long meeting ticket' };
const tasks = [...new Set(rows.map((r) => r.task))];

const readLog = (r) => fs.readFileSync(path.join(dir, r.file), 'utf8').split('\n').filter(Boolean).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
const shortName = (n) => n.replace(/^mcp__claude_ai_Atlassian_MCP__/, '').replace(/^mcp__distill-spike__/, '').replace(/_development$/, '');
// Tools called per AI turn, in order, read from the transcript.
const turnTools = (r) => {
  const turns = new Map();
  for (const e of readLog(r)) if (e.type === 'assistant' && e.message) {
    const a = turns.get(e.message.id) || [];
    for (const c of e.message.content || []) if (c.type === 'tool_use') a.push(shortName(c.name));
    turns.set(e.message.id, a);
  }
  return [...turns.values()];
};
const steps = (r) => `- ${r.task} ${r.side} #${r.run}: ${turnTools(r).map((a) => `[${a.join(', ') || 'answer'}]`).join(' ')}\n`;
// Tool results as text, each counted once.
const results = (r) => {
  const seen = new Set(), out = [];
  for (const e of readLog(r)) for (const b of (e.message && Array.isArray(e.message.content) ? e.message.content : [])) {
    if (b.type !== 'tool_result' || seen.has(b.tool_use_id)) continue;
    seen.add(b.tool_use_id);
    out.push(Array.isArray(b.content) ? b.content.map((x) => x.text || '').join('') : String(b.content || ''));
  }
  return out;
};
const parseDeep = (t) => { let v = t; for (let i = 0; i < 3 && typeof v === 'string'; i++) { try { v = JSON.parse(v); } catch { return null; } if (v && typeof v.content === 'string') v = v.content; } return v && typeof v === 'object' ? v : null; };
// Batched = the AI loaded the tool (ToolSearch) and called it in the same turn, saving a turn.
const batched = (r) => turnTools(r).some((a) => a.includes('ToolSearch') && a.some((n) => n !== 'ToolSearch'));
// Distill results (distill-run only) in call order: over the size cap? Unreadable results are counted, not hidden.
const distillRuns = (r) => {
  const ids = new Set();
  for (const e of readLog(r)) for (const b of (e.message && Array.isArray(e.message.content) ? e.message.content : []))
    if (b.type === 'tool_use' && /distill-run/.test(b.name)) ids.add(b.id);
  const seen = new Set(), out = [];
  for (const e of readLog(r)) for (const b of (e.message && Array.isArray(e.message.content) ? e.message.content : [])) {
    if (b.type !== 'tool_result' || !ids.has(b.tool_use_id) || seen.has(b.tool_use_id)) continue;
    seen.add(b.tool_use_id);
    const j = parseDeep(Array.isArray(b.content) ? b.content.map((x) => x.text || '').join('') : String(b.content || ''));
    out.push(j === null ? 'unreadable' : j.result && j.result.truncated === true ? 'over' : 'ok');
  }
  return out;
};
// Over-cap results, and how many of them were followed by another distill-run (a retry) in the same run.
const overCap = (r) => { const d = distillRuns(r); return { over: d.filter((x) => x === 'over').length,
  retried: d.filter((x, i) => x === 'over' && i < d.length - 1).length, unreadable: d.filter((x) => x === 'unreadable').length }; };
const pct1 = (d, r) => (r ? Math.round(1000 * (1 - d / r)) / 10 : 0);
const range = (v) => `${fmt(Math.min(...v))} to ${fmt(Math.max(...v))}`;
const perRun = (rs, extra = false) => {
  let s = `| Q | Side | Run | Correct | Total tokens | Net new tokens |${extra ? ' Cost-weighted |' : ''} AI turns | Tool calls |${extra ? ' Loaded and called in one turn |' : ''} Jira data chars | Emails seen | Seconds |\n|---|---|---|---|---|---|${extra ? '---|' : ''}---|---|${extra ? '---|' : ''}---|---|---|\n`;
  for (const r of rs) s += `| ${r.task} | ${r.side} | ${r.run} | ${r.correct ? 'yes' : '**NO**'} | ${fmt(r.totalTokens)} | ${fmt(r.netNewTokens)} |${extra ? ` ${r.costUnits === null ? 'n/a' : fmt(r.costUnits)} |` : ''} ${r.turns} | ${r.toolCalls} |${extra ? ` ${batched(r) ? 'yes' : 'no'} |` : ''} ${fmt(r.resultChars)} | ${r.emails} | ${r.secs} |\n`;
  return s;
};

let md;
if (ROUND === 1) {
  md = `# Quick-win retest (generated by test-data/score-retest.js from retest-results.json)\n\n`;
  md += `What changed (Distill v2.9.0, 27 Nov 2026): SKILL.md (when to use Distill, the call shape, "load and call in the same message"), `
     + `sandbox helpers grep() and sentences(), and resultLimit(n) to raise one run's result cap to 20,000 characters.\n\n`;
  md += `How it was run: fresh Claude Haiku racers, 3 per side per question, same question wording as race round 2. The Distill racer's prompt `
     + `also contained the SKILL.md text, as if a user had installed it. The Rovo racer used Atlassian's Rovo MCP as shipped, with no extra guide. `
     + `SKILL.md examples use made-up keys and words (PROJ-123, "release retro"), not the test questions. Baseline = race round 2 (1 run per side).\n\n`;
  md += `Honest limits: 3 runs is a small sample. In Claude Code a skill is normally loaded on demand, which can cost a turn of its own; here its text `
     + `was already in the prompt, which is how an always-on agent instruction (or a CLAUDE.md line) would work.\n\n`;
  md += `## Per run\n\n` + perRun(rows);
  md += `\n## Medians, and change against round 2\n\n| Q | Question | Side | Correct | Median total tokens | Median net new | Median turns | Round 2 total tokens | Round 2 turns |\n|---|---|---|---|---|---|---|---|---|\n`;
  const summary = {};
  for (const t of tasks) for (const side of ['rovo', 'distill']) {
    const xs = rows.filter((r) => r.task === t && r.side === side);
    const r2 = race.find((r) => r.round === 2 && r.task === t && r.side === side);
    summary[`${t}/${side}`] = { tot: median(xs.map((r) => r.totalTokens)), net: median(xs.map((r) => r.netNewTokens)), turns: median(xs.map((r) => r.turns)) };
    md += `| ${t} | ${NAMES[t] || t} | ${side} | ${xs.filter((r) => r.correct).length}/${xs.length} | ${fmt(summary[`${t}/${side}`].tot)} | ${fmt(summary[`${t}/${side}`].net)} | ${summary[`${t}/${side}`].turns} | ${r2 ? fmt(r2.totalTokens) : '-'} | ${r2 ? r2.turns : '-'} |\n`;
  }
  md += `\n## Verdict per question (median total tokens, Distill vs Rovo)\n\n`;
  for (const t of tasks) {
    const d = summary[`${t}/distill`], r = summary[`${t}/rovo`];
    const s = pct(d.tot, r.tot);
    md += `- **${t}**: Distill ${fmt(d.tot)} vs Rovo ${fmt(r.tot)} total tokens, ${s >= 0 ? `**${s}% fewer** (Distill wins)` : `**${-s}% more** (Distill still loses)`}; `
       + `net new ${fmt(d.net)} vs ${fmt(r.net)} (${pct(d.net, r.net) >= 0 ? pct(d.net, r.net) + '% fewer' : -pct(d.net, r.net) + '% more'}); turns ${d.turns} vs ${r.turns}.\n`;
  }
  md += `\n## Against each side's best run seen so far (fewest total tokens, round 2 or this retest)\n\n`
     + `Racers do not always behave the same way (for example, whether they load a tool and call it in the same turn), so this is the strictest comparison.\n\n`;
  for (const t of tasks) {
    const best = (side) => Math.min(...rows.filter((r) => r.task === t && r.side === side).map((r) => r.totalTokens),
      ...race.filter((r) => r.round === 2 && r.task === t && r.side === side).map((r) => r.totalTokens));
    const d = best('distill'), r = best('rovo'), s = pct(d, r);
    md += `- **${t}**: best Distill ${fmt(d)} vs best Rovo ${fmt(r)}: ${Math.abs(s) <= 2 ? `**a tie** (${s >= 0 ? s + '% fewer' : -s + '% more'})` : s > 0 ? `**${s}% fewer**` : `**${-s}% more** (Distill loses)`}.\n`;
  }
  md += `\n## Steps per run (one [ ] per AI turn)\n\n` + rows.map(steps).join('');
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'evidence', 'RETEST-REPORT.md'), md);
} else {
  // Round 2: the fair retest. Tie rule fixed before the runs: within 10% of each other on median total tokens = level.
  // The cost-weighted and net-new lines were added AFTER the results were seen (cold review, 27 Nov), so they are
  // reported as extra lines only and never change the verdict.
  const TIE = 10;
  const prev = all.filter((r) => r.round === ROUND - 1);
  const raceTasks = [...new Set(race.map((r) => r.task))];
  // Each round's guides are saved as used (SKILL.md changes between rounds), and every racer prompt is checked to
  // contain its side's guide exactly, so the lengths below are the guides the racers really read.
  const guideText = { distill: fs.readFileSync(path.join(__dirname, 'guides', `SKILL-retest${ROUND}.md`), 'utf8').replace(/\r\n/g, '\n').trim(),
    rovo: fs.readFileSync(path.join(__dirname, 'guides', 'rovo-guide-retest2.md'), 'utf8').replace(/\r\n/g, '\n').trim() };
  const guideChars = { distill: guideText.distill.length, rovo: guideText.rovo.length };
  for (const r of rows) {
    const u = readLog(r).find((e) => e.type === 'user' && e.message);
    const c = u.message.content;
    const txt = (typeof c === 'string' ? c : c.map((x) => x.text || '').join('')).replace(/\r\n/g, '\n');
    if (!txt.includes(guideText[r.side])) throw new Error(`${r.file}: prompt does not contain the saved ${r.side} guide for round ${ROUND}`);
  }
  const xs = (t, side, rs = rows) => rs.filter((r) => r.task === t && r.side === side);
  const med = (t, side, k, rs = rows) => { const v = xs(t, side, rs).map((r) => r[k]); return v.some((n) => n === null) ? null : median(v); };
  const diff = (d, r) => { const s = pct(d, r); return s >= 0 ? `${s}% fewer` : `${-s}% more`; };
  const diff1 = (d, r) => { const s = pct1(d, r); return s >= 0 ? `${s}% fewer` : `${-s}% more`; };
  const p = PRICE['claude-haiku-5-5'];

  const R3 = ROUND >= 3; // rounds after a fix: compared with the round before, same Rovo guide
  const VER = { 2: 'v2.13', 3: 'v2.14', 4: 'v2.15' };
  if (ROUND === 4) {
    // RETEST4: S2 only, after v2.15. Rule fixed before the runs (JOURNAL 27 Nov): same 10% rule as RETEST2 and RETEST3.
    md = `# After the second fix, RETEST4 (generated by test-data/score-retest.js from retest4-results.json)\n\n`;
    md += `Why: v2.14 made S2 worse (RETEST3-REPORT.md: Distill 1 of 3 correct). Its grep budget kept hits in document order, so a long transcript used up the budget `
       + `and the one comment line with the answer was dropped. v2.15 changes the approach instead of the limits: readTicket() returns one whole ticket, description and `
       + `every comment in full, as compact plain text in one call (what Rovo's search does, without its JSON wrapping and without cutting comments at about 500 characters); `
       + `grep() keeps the lines matching the most search words when not all fit; and SKILL.md says to read one long ticket whole instead of guessing search words. `
       + `Distill gets the new SKILL.md (${fmt(guideChars.distill)} characters); the Rovo racer gets the same rovo-guide.md as in RETEST2 and RETEST3 (${fmt(guideChars.rovo)} characters).\n\n`;
    md += `How it was run: Distill v2.15, fresh Claude Haiku racers, 3 per side, the same question wording as RETEST2 (prompts built by test-data/make-retest2-prompts.js `
       + `with tag RETEST4; only the tag and the Distill guide differ). Rule fixed before the runs, the same as before: within ${TIE}% on median total tokens = level.\n\n`;
    md += `Honest limits: this re-measures the SAME question the fix was designed for, so it can show the fix works here, not that it works in general. `
       + `Benchmark v3 must confirm it on questions written before any v3 tuning. Only ${tasks.join(', ')} was re-run (${tasks.length} of ${raceTasks.length} race questions). 3 runs per side is a small sample.\n\n`;
  } else if (ROUND === 3) {
    // RETEST3: S2 only, after v2.14. Rule fixed before the runs (JOURNAL 27 Nov): same 10% rule as RETEST2.
    md = `# After the fix, RETEST3 (generated by test-data/score-retest.js from retest3-results.json)\n\n`;
    md += `Why: in RETEST2 (RETEST2-REPORT.md) Distill lost the long-ticket question S2, partly because grep() on common words made results bigger than the cap, `
       + `so Distill sent back only a hint and the AI re-ran its script. v2.14 changes three things: an over-size result now keeps the whole list items that fit; `
       + `grep() keeps itself under a size budget and says how many hits it left out; and the SKILL.md long-ticket example finds and reads the ticket in one script. `
       + `Distill gets the new SKILL.md (${fmt(guideChars.distill)} characters); the Rovo racer gets the same rovo-guide.md as in RETEST2 (${fmt(guideChars.rovo)} characters).\n\n`;
    md += `How it was run: Distill v2.14, fresh Claude Haiku racers, 3 per side, the same question wording as RETEST2 (prompts built by test-data/make-retest2-prompts.js `
       + `with tag RETEST3; only the tag and the Distill guide differ from RETEST2). Rule fixed before the runs, the same as RETEST2: within ${TIE}% on median total tokens = level.\n\n`;
    md += `Honest limits: this re-measures the SAME question the fix was designed for, so it can show the fix works here, not that it works in general. `
       + `Benchmark v3 must confirm it on questions written before any v3 tuning. Only ${tasks.join(', ')} was re-run (${tasks.length} of ${raceTasks.length} race questions). 3 runs per side is a small sample.\n\n`;
  } else {
  md = `# Fair retest, RETEST2 (generated by test-data/score-retest.js from retest2-results.json)\n\n`;
  md += `Why: in the first retest (RETEST-REPORT.md) only the Distill racer got a how-to guide (SKILL.md). That favoured Distill. `
     + `Here BOTH racers get an equally long, equally helpful guide for their own tools. Distill gets SKILL.md (${fmt(guideChars.distill)} characters), `
     + `the Rovo racer gets test-data/rovo-guide.md (${fmt(guideChars.rovo)} characters): which tool for what, load and call in the same message, `
     + `name only the fields you need, read a ticket and its comments in one search. Every tip in it was checked on the live site first, `
     + `and a separate reviewer checked both guides for fairness and for leaked answers before any run.\n\n`;
  md += `How it was run: Distill v2.13, fresh Claude Haiku racers, 3 per side per question, the same question wording as before `
     + `(each prompt was built by test-data/make-retest2-prompts.js from the saved first-retest prompt; only the tag and the guide differ). `
     + `Rule fixed before the runs: if the two medians are within ${TIE}% of each other on total tokens, the question is called level.\n\n`;
  md += `Scope and limits: only ${tasks.length} of the ${raceTasks.length} race questions (${tasks.join(', ')}) were re-run here, the two Distill had lost or only drawn. `
     + `The other ${raceTasks.length - tasks.length} are not re-measured with a Rovo guide. 3 runs per side is a small sample. Both guides are pasted into the prompt, `
     + `which is how an always-on instruction works; a skill loaded on demand could cost a turn of its own on either side.\n\n`;
  }

  // Headline: the pre-set rule.
  md += `## Headline: verdict on the rule fixed before the runs (median total tokens; level if within ${TIE}%)\n\n`
     + `| Q | Question | Correct (Distill / Rovo) | Distill median | Rovo median | Difference | Verdict | Turns (D / R) |\n|---|---|---|---|---|---|---|---|\n`;
  const verdicts = {};
  for (const t of tasks) {
    const d = med(t, 'distill', 'totalTokens'), r = med(t, 'rovo', 'totalTokens'), s = pct(d, r);
    const v = Math.abs(s) <= TIE ? 'level' : s > 0 ? 'Distill fewer' : 'Distill more';
    verdicts[t] = v;
    md += `| ${t} | ${NAMES[t] || t} | ${xs(t, 'distill').filter((x) => x.correct).length}/${xs(t, 'distill').length} / ${xs(t, 'rovo').filter((x) => x.correct).length}/${xs(t, 'rovo').length} | ${fmt(d)} | ${fmt(r)} | `
       + `${diff(d, r)} | **${v}** | ${med(t, 'distill', 'turns')} / ${med(t, 'rovo', 'turns')} |\n`;
  }

  // Secondary lines.
  md += `\n## Extra lines (${R3 ? 'first added after the RETEST2 results were seen; ' : 'added after the results were seen, so '}they do NOT change the verdict above)\n\n`
     + `Total tokens counts every token the AI reads, including the same instructions re-read from cache on every turn. Two other ways to count:\n\n`
     + `- **Net new tokens**: each piece of new context counted once (last turn's context minus the first turn's, plus all output). It ignores the cost of an extra turn.\n`
     + `- **Cost-weighted tokens**: each token weighted by what it costs on Claude Haiku 5.5, in "base input token" units: fresh input ${p.input}, cache write ${p.cacheWrite5m} `
     + `(5-minute cache; 1-hour cache ${p.cacheWrite1h}), cache read ${p.cacheRead}, output ${p.output}. Source: Anthropic's pricing page `
     + `(https://platform.claude.com/docs/en/about-claude/pricing), ratios kept in test-data/score-race.js. A re-read from cache costs a tenth of fresh input, so an extra turn counts for less here. `
     + `It is noisy: a run whose instructions were not yet cached pays the cache-write price for them (see the range per side).\n\n`
     + `| Q | Verdict (headline) | Net new, Distill / Rovo | Net new difference | Cost-weighted median, Distill / Rovo | Cost-weighted difference | Cost-weighted range, Distill / Rovo |\n|---|---|---|---|---|---|---|\n`;
  for (const t of tasks) {
    const nd = med(t, 'distill', 'netNewTokens'), nr = med(t, 'rovo', 'netNewTokens');
    const cd = med(t, 'distill', 'costUnits'), cr = med(t, 'rovo', 'costUnits');
    const na = cd === null || cr === null;
    md += `| ${t} | ${verdicts[t]} | ${fmt(nd)} / ${fmt(nr)} | ${diff(nd, nr)} | ${na ? 'n/a' : `${fmt(cd)} / ${fmt(cr)}`} | ${na ? 'n/a' : diff1(cd, cr)} | `
       + `${na ? 'n/a' : `${range(xs(t, 'distill').map((r) => r.costUnits))} / ${range(xs(t, 'rovo').map((r) => r.costUnits))}`} |\n`;
  }
  const nnWins = tasks.filter((t) => verdicts[t] === 'Distill more' && med(t, 'distill', 'netNewTokens') < med(t, 'rovo', 'netNewTokens'));
  if (nnWins.length) md += `\nNet new is the only measure here on which Distill uses less (${nnWins.join(', ')}). It leaves out the cost of each extra turn, `
     + `which is exactly where Distill lost, so it cannot stand in for the verdict: on the rule fixed in advance Distill used more tokens on ${nnWins.join(' and ')}.\n`;

  // Why Distill lost, from the logs.
  md += `\n## ${R3 ? 'What decided it' : 'Why Distill lost'} (read from the transcripts)\n\n`;
  for (const t of tasks) {
    const bD = xs(t, 'distill').filter(batched).length, bR = xs(t, 'rovo').filter(batched).length;
    const n = xs(t, 'distill').length;
    const calls = (side) => xs(t, side).map((r) => r.jiraCalls).join(', ');
    md += `- **${t} (${NAMES[t] || t})**: the AI loaded the tool and called it in the same turn in ${bD} of ${n} Distill runs and ${bR} of ${xs(t, 'rovo').length} Rovo runs `
       + `(when not batched, the instructions, about ${fmt(med(t, 'distill', 'baseContext'))} tokens, are read once more from cache: a large count in total tokens, billed at a tenth of fresh input). `
       + `Calls to the Jira tool per run: Distill ${calls('distill')}; Rovo ${calls('rovo')}.`;
    const docs = xs(t, 'distill').map((r) => turnTools(r).flat().filter((n) => n === 'distill-docs').length);
    if (docs.some((k) => k > 0)) md += ` Of Distill's calls, distill-docs (the optional help tool, which SKILL.md says is not needed) was called ${docs.join(', ')} times per run.`;
    const oc = xs(t, 'distill').map(overCap);
    if (oc.some((k) => k.over > 0)) md += ` Distill results that came back over the size cap (a hint and a short preview instead of the answer): ${oc.map((k) => k.over).join(', ')} per run; `
       + `${oc.reduce((a, k) => a + k.retried, 0)} of these ${oc.reduce((a, k) => a + k.over, 0)} were followed by another distill-run in the same run.`;
    if (oc.some((k) => k.unreadable > 0)) md += ` (${oc.reduce((a, k) => a + k.unreadable, 0)} Distill results could not be read by this script and are not counted above.)`;
    // Rovo search cuts comment bodies; show where the needed due date sat in what was kept.
    if (t === 'S2') {
      const body = (c) => (typeof c.body === 'string' ? c.body : JSON.stringify(c.body));
      const perRun = xs(t, 'rovo').map((r) => {
        let cut = 0, total = 0; const kept = [], pos = [];
        for (const j of results(r).map(parseDeep)) for (const iss of (j && j.issues && j.issues.nodes) || []) {
          const cs = (iss.fields && iss.fields.comment && iss.fields.comment.comments) || [];
          total += cs.length;
          for (const c of cs) {
            if (c.bodyTruncated === true) { cut++; kept.push(body(c).length); }
            const k = body(c).search(S2_DUE);
            if (k >= 0) pos.push({ at: k, cut: c.bodyTruncated === true });
          }
        }
        return { cut, total, kept, pos };
      });
      const sig = (s) => JSON.stringify(s);
      if (perRun.length && perRun.every((s) => s.cut > 0)) {
        const same = perRun.every((s) => sig(s) === sig(perRun[0]));
        const allKept = perRun.flatMap((s) => s.kept);
        md += ` Note on Rovo's side: in ${perRun.length} of ${perRun.length} Rovo runs its search returned comments cut short `
           + `(${perRun.map((s) => `${s.cut} of ${s.total}`).join('; ')} comments marked bodyTruncated, ${range(allKept)} characters kept${same ? ', identical in every run' : ''}). `;
        const where = perRun.flatMap((s) => s.pos.filter((x) => x.cut).map((x) => x.at));
        md += where.length
          ? `The due date it needed sat at character ${[...new Set(where)].join(', ')} of a cut comment's kept text, so it was found; a fact further into a comment would have been cut off. `
            + `A question where the fact sits deep in a long comment is planned for benchmark v3 (HANDOFF.md).`
          : `The due date was not found inside a cut comment.`;
      }
    }
    md += `\n`;
  }

  // Distill against its own previous round.
  const P = `RETEST${ROUND - 1}`, C = `RETEST${ROUND}`;
  md += R3 ? `\n## Distill before this fix (${P}, ${VER[ROUND - 1]}) and after it (${C}, ${VER[ROUND]}): same question, same Rovo guide\n\n`
           : `\n## Distill against its own first retest (same version v2.13 except SKILL.md; RETEST1 Rovo had no guide)\n\n`;
  md += `| Q | Distill median total, ${P} | Distill median total, ${C} | Change | Distill median turns, ${P} / ${C} | Rovo median total, ${P} / ${C} |\n|---|---|---|---|---|---|\n`;
  for (const t of tasks) {
    const a = med(t, 'distill', 'totalTokens', prev), b = med(t, 'distill', 'totalTokens');
    md += `| ${t} | ${fmt(a)} | ${fmt(b)} | ${b > a ? `**${-pct(b, a)}% more (Distill itself did worse)**` : `${pct(b, a)}% fewer`} | ${med(t, 'distill', 'turns', prev)} / ${med(t, 'distill', 'turns')} | `
       + `${fmt(med(t, 'rovo', 'totalTokens', prev))} / ${fmt(med(t, 'rovo', 'totalTokens'))} |\n`;
  }
  if (!R3) md += `\nSo the change since the first retest has two parts: the Rovo racer now has a guide (its medians are in "In plain words" below), and Distill's own racers took more turns this time `
     + `(median ${tasks.map((t) => `${t} ${med(t, 'distill', 'turns', prev)} to ${med(t, 'distill', 'turns')}`).join(', ')}). The first retest's Rovo racer had no guide, so this is not a controlled comparison.\n`;

  md += `\n## What each guide adds to the very first turn\n\n`
     + `The first turn's context holds the instructions, the tool list and the guide.\n\n`
     + `| Side | Guide | Median first-turn context, ${C} | Median first-turn context, ${P} | Difference | What the difference means |\n|---|---|---|---|---|---|\n`;
  for (const side of ['rovo', 'distill']) {
    const b2 = median(rows.filter((r) => r.side === side).map((r) => r.baseContext));
    const b1 = median(prev.filter((r) => r.side === side).map((r) => r.baseContext));
    md += `| ${side} | ${side === 'rovo' ? (R3 ? 'rovo-guide.md (unchanged)' : 'rovo-guide.md (new)') : (R3 ? `SKILL.md (as used in ${C})` : 'SKILL.md (current)')} | ${fmt(b2)} | ${fmt(b1)} | ${b2 - b1 >= 0 ? '+' : ''}${fmt(b2 - b1)} | `
       + `${side === 'rovo' ? (R3 ? 'same guide both rounds, so this is run-to-run noise' : 'the whole guide (RETEST1 Rovo racer had none)') : `NOT the guide's cost: ${P} already had ${R3 ? 'a' : 'an older'} SKILL.md, so this is only the change in its length`} |\n`;
  }

  md += `\n## In plain words\n\n`;
  for (const t of tasks) {
    const d = med(t, 'distill', 'totalTokens'), r = med(t, 'rovo', 'totalTokens'), r1 = med(t, 'rovo', 'totalTokens', prev);
    const cd = med(t, 'distill', 'costUnits'), cr = med(t, 'rovo', 'costUnits');
    md += `- **${t} (${NAMES[t]})**: on the rule fixed in advance, ${verdicts[t] === 'level' ? 'level' : verdicts[t] === 'Distill fewer' ? `Distill used ${pct(d, r)}% fewer tokens` : `Distill loses: it used ${-pct(d, r)}% more tokens`}. `
       + `Weighted by price it is ${cd === null || cr === null ? 'not measured' : diff1(cd, cr)} (an extra line, not the verdict). `
       + (R3 ? `Distill's own median went from ${fmt(med(t, 'distill', 'totalTokens', prev))} before the fix to ${fmt(d)} (${diff(d, med(t, 'distill', 'totalTokens', prev))}); Rovo's, with the same guide, from ${fmt(r1)} to ${fmt(r)}.\n`
             : `With its guide, the Rovo racer's median went from ${fmt(r1)} to ${fmt(r)} tokens (${diff(r, r1)}).\n`);
  }
  md += `\n## Per run\n\n` + perRun(rows, true);
  md += `\n## Steps per run (one [ ] per AI turn)\n\n` + rows.map(steps).join('');
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'evidence', `RETEST${ROUND}-REPORT.md`), md);
}
console.log(md);
