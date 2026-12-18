// Builds the results page for judges (docs/results-explainer.html) and its data (docs/results-data.json) from the saved
// result files. Every number on the page is computed here from files that scripts produced from the raw logs; none is
// typed by hand. The plain-words "why" notes per question come from docs/why-notes.json (written from an independent
// reviewer's reading of every run, with transcript references). verify.js re-runs this and fails if either output
// differs, so the page cannot drift from the evidence.
// 27 Nov: rewritten around the fair re-races. 28 Nov: rebuilt as a story ("tried this, got that, why, so next")
// after four independent reviews (fairness, variance and why, truth check, story and design). Usage: node docs/build-results-page.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const J = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8').replace(/^﻿/, ''));
const has = (f) => fs.existsSync(path.join(root, f));
const race = J('test-data/race-results.json');
const inj = J('test-data/injection-results.json');
const filt = J('test-data/filter-public-results.json');
const fp = J('test-data/fp-scan-results.json');
const soak = J('evidence/forge-logs/soak-2026-11-27-summary.json');
const key = J('test-data/answer-key.json');
const alc = J('test-data/always-load-cost.json');
const WHY = J('docs/why-notes.json');
// Permission proof (PERM-REPORT.md, from test-data/score-perm.js): read, never typed (cold review 6 Dec found the page
// still said "not yet tested" after the test had passed).
const PERM = J('test-data/perm-results.json');
const permU2 = PERM.summary['user2 distill'];
const regressionSrc = fs.readFileSync(path.join(root, 'distill-spike', 'tests', 'regression.mjs'), 'utf8');
// Sandbox limits for "How it works", read from the app's source so the page cannot drift from the deployed code.
const sandboxSrc = fs.readFileSync(path.join(root, 'distill-spike', 'src', 'sandbox.js'), 'utf8');
const docsSrc = fs.readFileSync(path.join(root, 'distill-spike', 'src', 'docs.js'), 'utf8');
// A4 (6 Dec): the call limit is the exported MAX_CALLS (300) and the request backstop MAX_REQUESTS (500), both in
// sandbox.js. The race rounds ran with a 100-call limit: RACE_CALLS keeps that fact for the page's history lines.
const RACE_CALLS = 100;
const lim = (() => { const m = /timeoutMs = (\d+), memoryMb = (\d+), maxCalls = MAX_CALLS, maxResultChars = (\d+)/.exec(sandboxSrc);
  const c = /export const MAX_CALLS = (\d+);/.exec(sandboxSrc), q = /export const MAX_REQUESTS = (\d+);/.exec(sandboxSrc);
  const x = /RESULT_LIMIT_MAX = (\d+)/.exec(docsSrc); if (!m || !c || !q || !x) throw new Error('sandbox limits not found in source');
  return { secs: Number(m[1]) / 1000, mb: Number(m[2]), calls: Number(c[1]), requests: Number(q[1]), chars: Number(m[3]), maxChars: Number(x[1]) }; })();
const R = {}; for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) { const f = `test-data/retest${n === 1 ? '' : n}-results.json`; if (has(f)) R[n] = J(f); }

const MULTI = ['T3', 'T4', 'T6', 'T7', 'T10', 'T11', 'T12'];
const SIMPLE = ['T1', 'T2', 'T5', 'T8', 'T9', 'S2'];
const ORDER = [...MULTI, ...SIMPLE];
const NAMES = { T1: 'One ticket lookup', T2: 'Open top-priority bugs', T3: 'Open work per team', T4: 'Bugs with no fix (reads descriptions and comments)',
  T5: 'Overdue work', T6: 'Epic progress', T7: 'Work blocked by open work', T8: 'Unassigned security issues', T9: 'Workload by priority',
  T10: 'Word search incl. comments', T11: 'In progress with no comments', T12: 'Project totals', S2: 'Facts in one long meeting ticket' };
const TIE = 10;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const medOrNull = (xs) => (xs.some((v) => v === null || v === undefined) ? null : median(xs));
const pct = (d, r) => (r ? Math.round(100 * (1 - d / r)) : 0);
const pct1 = (d, r) => (r ? Math.round(1000 * (1 - d / r)) / 10 : 0);
const fmt = (n) => Number(n).toLocaleString('en-US');
const k = (n) => (n < 1000 ? fmt(n) : n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : fmt(Math.round(n / 1000) * 1000)); // plain words: 123,000 or 2.6 million, never 2636k
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// One race round, judged with the rule fixed before the runs: correctness first, then median total tokens (level within 10%).
function judge(rows) {
  const tasks = ORDER.filter((t) => rows.some((r) => r.task === t && r.side === 'distill') && rows.some((r) => r.task === t && r.side === 'rovo'));
  const q = {};
  for (const t of tasks) {
    const xs = (s) => rows.filter((r) => r.task === t && r.side === s);
    const m = (s, f) => median(xs(s).map((x) => x[f]));
    const cD = xs('distill').filter((r) => r.correct).length, cR = xs('rovo').filter((r) => r.correct).length;
    const d = m('distill', 'totalTokens'), r = m('rovo', 'totalTokens'), s = pct(d, r);
    const verdict = cD < cR ? 'worse' : cD > cR ? 'better' : Math.abs(s) <= TIE ? 'level' : s > 0 ? 'better' : 'worse';
    const byCorrect = cD !== cR;
    const why = byCorrect ? `${cD > cR ? 'more' : 'fewer'} correct runs` : verdict === 'level' ? `within ${TIE}%` : `${Math.abs(s)}% ${s > 0 ? 'fewer' : 'more'} tokens`;
    const costD = medOrNull(xs('distill').map((x) => x.costUnits)), costR = medOrNull(xs('rovo').map((x) => x.costUnits));
    const range = (side) => { const v = xs(side).map((x) => x.totalTokens); return [Math.min(...v), Math.max(...v)]; };
    q[t] = { t, name: NAMES[t], multi: MULTI.includes(t), n: xs('distill').length, nR: xs('rovo').length, cD, cR, d, r, save: s, verdict, why, byCorrect,
      emailsD: xs('distill').reduce((a, x) => a + x.emails, 0), emailsR: xs('rovo').reduce((a, x) => a + x.emails, 0),
      turnsD: m('distill', 'turns'), turnsR: m('rovo', 'turns'), callsD: m('distill', 'jiraCalls'), callsR: m('rovo', 'jiraCalls'),
      innerD: m('distill', 'innerJira') || 0, innerMaxD: Math.max(...xs('distill').map((x) => x.innerJira || 0)), limitHitsD: xs('distill').reduce((a, x) => a + (x.callLimitHits || 0), 0),
      secsD: m('distill', 'secs'), secsR: m('rovo', 'secs'), fileD: m('distill', 'fileCalls') || 0, fileR: m('rovo', 'fileCalls') || 0,
      extraStepD: xs('distill').filter((x) => x.turns > 2).length, extraStepR: xs('rovo').filter((x) => x.turns > 2).length,
      charsD: m('distill', 'resultChars'), charsR: m('rovo', 'resultChars'), costD, costR, costSave: costD !== null && costR !== null ? pct1(costD, costR) : null,
      rangeD: range('distill'), rangeR: range('rovo'),
      // 7 Dec (PLAN v3 H4): net new tokens (what the AI had to read for the first time, not re-read instructions).
      netD: medOrNull(xs('distill').map((x) => x.netNewTokens)), netR: medOrNull(xs('rovo').map((x) => x.netNewTokens)) };
    q[t].netSave = q[t].netD !== null && q[t].netR ? pct(q[t].netD, q[t].netR) : null;
  }
  const list = tasks.map((t) => q[t]);
  const cnt = (v, f = () => true) => list.filter((x) => x.verdict === v && f(x)).length;
  const sumD = list.reduce((a, x) => a + x.d, 0), sumR = list.reduce((a, x) => a + x.r, 0);
  const multi = list.filter((x) => x.multi);
  return { q, list, tasks, better: cnt('better'), level: cnt('level'), worse: cnt('worse'), multiBetter: cnt('better', (x) => x.multi), multiN: multi.length,
    simpleBetter: cnt('better', (x) => !x.multi), simpleLevel: cnt('level', (x) => !x.multi), simpleWorse: cnt('worse', (x) => !x.multi),
    correctD: list.reduce((a, x) => a + x.cD, 0), correctR: list.reduce((a, x) => a + x.cR, 0), runsD: list.reduce((a, x) => a + x.n, 0), runsR: list.reduce((a, x) => a + x.nR, 0),
    sumSave: pct(sumD, sumR), multiSaveMin: multi.length ? Math.min(...multi.map((x) => x.save)) : null, multiSaveMax: multi.length ? Math.max(...multi.map((x) => x.save)) : null,
    emailsD: list.reduce((a, x) => a + x.emailsD, 0), emailsR: list.reduce((a, x) => a + x.emailsR, 0), losses: list.filter((x) => x.verdict === 'worse').map((x) => x.t),
    base: median(rows.map((x) => x.baseContext).filter((v) => v)) };
}
const raceRound = (rd) => race.filter((r) => r.round === rd);
const J5 = judge(R[5]), J6 = R[6] ? judge(R[6]) : null, J7 = R[7] ? judge(R[7]) : null, J8 = R[8] ? judge(R[8]) : null, J9 = R[9] ? judge(R[9]) : null;
const MAINN = J9 ? 9 : J8 ? 8 : 5; // RETEST8 (28 Nov 08:10) and then RETEST9 (28 Nov ~11:58) were each declared the main result before they ran
const SETUPS = [J9 && [9, J9, 'Main (last tilts removed)', 'as RETEST8, plus Rovo’s guide says where comments are cut, and Rovo’s prompt suggests its comments tool and no longer says to load “first”'], J8 && [8, J8, J9 ? 'Earlier main' : 'Main (after fixes)', 'Atlassian’s direct Rovo server, saved-file reading allowed for both, corrected guides'], [5, J5, J8 ? 'Earlier race' : 'Main', 'tools load when needed, claude.ai connector; saved-file reading blocked (tilted toward Distill)'], [6, J6, 'Shared example', 'same, plus one matching example in both guides; saved-file reading blocked'], [7, J7, 'Always loaded', 'both tools loaded up front; saved-file reading blocked']].filter((s) => s && s[1]);
const M = J9 || J8 || J5;
const r7base = (side) => median(R[7].filter((r) => r.side === side).map((r) => r.baseContext));

// Robustness across setups (the reviewers asked to headline only what every setup agrees on).
const multiWins = M.list.filter((x) => x.multi && x.verdict === 'better'), winMin = multiWins.length ? Math.min(...multiWins.map((x) => x.save)) : 0;
const multiLevel = M.list.filter((x) => x.multi && x.verdict === 'level').map((x) => x.t);
const softWins = M.list.filter((x) => x.multi && x.verdict === 'better' && !x.byCorrect && x.rangeR[0] < x.rangeD[0]).map((x) => x.t);
// Run overlap (28 Nov review): wins where some Rovo run used fewer tokens than Distill's dearest run, and any question where
// Rovo's cheapest run beat every Distill run. With 3 runs a side these show how far single runs can swing.
const overlapWins = M.list.filter((x) => x.verdict === 'better' && !x.byCorrect && x.rangeR[0] < x.rangeD[1]).map((x) => x.t);
const rovoCheapest = M.list.filter((x) => x.rangeR[0] < x.rangeD[0]).map((x) => x.t);
// The tie rule compares the whole-percent figure (pct rounds), so a gap of 10.4% counts as level. Named on the page.
const roundedTies = M.list.filter((x) => !x.byCorrect && x.verdict === 'level' && Math.abs(pct1(x.d, x.r)) > TIE).map((x) => `${x.t} (${Math.abs(pct1(x.d, x.r))}%)`);
const roundedTiesFavourRovo = M.list.filter((x) => !x.byCorrect && x.verdict === 'level' && Math.abs(pct1(x.d, x.r)) > TIE).every((x) => x.d < x.r);
// Lead examples: the biggest win and a many-ticket question that came out level (28 Nov review: T7 alone flatters Distill).
const bigEx = [...multiWins].sort((a, b) => b.save - a.save)[0], levelEx = M.list.find((x) => x.multi && x.verdict === 'level');
const rovoFileRuns = R[MAINN].filter((x) => x.side === 'rovo' && x.fileCalls > 0);
const rovoMissesOther = SETUPS.filter(([n, j]) => n !== MAINN && j.correctR < j.runsR).sort((a, b) => a[0] - b[0]).map(([n, j]) => `RETEST${n} (${j.runsR - j.correctR} of ${j.runsR})`);
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const noMultiLoss = SETUPS.every(([, j]) => j.list.every((x) => !x.multi || x.verdict !== 'worse'));
const allMulti = SETUPS.every(([, j]) => j.multiBetter === j.multiN);
const multiMin = Math.min(...SETUPS.map(([, j]) => j.multiSaveMin)), multiMax = Math.max(...SETUPS.map(([, j]) => j.multiSaveMax));
const allDistillRight = SETUPS.every(([, j]) => j.correctD === j.runsD);
const guideLen = (f) => fs.readFileSync(path.join(root, 'test-data', 'guides', f), 'utf8').replace(/\r\n/g, '\n').trim().length;
const guide5 = { d: guideLen('SKILL-retest5.md'), r: guideLen('rovo-guide-retest2.md') };
const rovoNoWrite = alc.rovoWriteToolsOff && alc.rovoWriteToolsOff.savedByTurningOffWrites ? alc.rovoExtra - alc.rovoWriteToolsOff.savedByTurningOffWrites : null;
const simpleCost = (j) => { const xs = j.list.filter((x) => !x.multi && x.costSave !== null); return xs.length ? [Math.min(...xs.map((x) => x.costSave)), Math.max(...xs.map((x) => x.costSave))] : null; };

// Every test, in order: what I tried, what came out (computed), why (from the reports and journal), what I did next.
const sumLine = (j) => `Right answers ${j.correctD}/${j.runsD} Distill, ${j.correctR}/${j.runsR} Rovo. Distill fewer tokens on ${j.better}, level on ${j.level}, more on ${j.worse}${j.losses.length ? ` (${j.losses.join(', ')})` : ''}.`;
const scope = (j) => `${j.tasks.length === ORDER.length ? `all ${j.tasks.length} questions` : j.tasks.join(' and ')}, ${j.list[0].n} run${j.list[0].n > 1 ? 's' : ''} a side`;
const r1 = judge(raceRound(1)), r2 = judge(raceRound(2));
const steps = [
  { name: 'Race round 1', when: '26 Nov', badge: ['old', 'Superseded'], tried: `First race, ${scope(r1)}, no guide for either side.`, result: sumLine(r1),
    why: 'On the simple questions Distill\'s AI spent an extra step reading the help each time, because the AI app kept an old description of the tool.',
    next: 'Renamed the tool so the AI saw the new description.' },
  { name: 'Race round 2', when: '26 Nov', badge: ['old', 'Superseded'], tried: 'Same race after the rename.', result: sumLine(r2),
    why: 'Big wins on questions that touch many tickets. Two losses: T1 (one extra loading step) and S2 (the AI explored the long ticket in three scripts).',
    next: 'Wrote a how-to guide for Distill and added text search inside scripts.' },
  { name: 'RETEST1', when: '27 Nov', badge: ['bad', 'Not counted'], tried: `T1 and S2 again after those quick wins, ${R[1][0] ? `${judge(R[1]).list[0].n} runs a side` : ''}. Only Distill had a guide.`, result: sumLine(judge(R[1])),
    why: 'Not a fair test: Rovo had no guide. I do not count this result.', next: 'Wrote an equally long guide for Rovo, with its tips checked live, and had it reviewed.' },
  { name: 'RETEST2', when: '27 Nov', badge: ['bad', 'Distill lost'], tried: 'T1 and S2 with an equal guide on both sides.', result: sumLine(judge(R[2])),
    why: 'T1: an extra loading step again. S2: Distill sent oversized results back as a hint only, so the AI had to retry.', next: 'Changed how Distill handles big results.' },
  { name: 'RETEST3', when: '27 Nov', badge: ['bad', 'Made it worse'], tried: 'S2 after that change (a size budget on text search).', result: sumLine(judge(R[3])),
    why: 'The budget kept matches in document order, so a long transcript used it up and the one comment with the answer was cut off. Wrong answers.', next: 'Undid it and redesigned.' },
  { name: 'RETEST4', when: '27 Nov', badge: ['good', 'Fixed'], tried: 'S2 after the redesign: readTicket returns one whole ticket, every comment in full, in one call.', result: sumLine(judge(R[4])),
    why: 'No more exploring: one call, then the answer. This is the same question re-measured, so it still needs new questions to confirm.', next: 'Re-race all 13 questions on equal terms.' },
  { name: 'RETEST5', when: '27 Nov', badge: J8 ? ['old', 'Former main'] : ['main', 'Main result'], tried: `${scope(J5)[0].toUpperCase()}${scope(J5).slice(1)}. Both sides get a reviewed guide of similar length (Distill's ${guide5.d.toLocaleString('en-US')} characters, Rovo's ${guide5.r.toLocaleString('en-US')}); each racer is its own Claude Code session; the verdict rule was written before the runs.`, result: sumLine(J5),
    why: (J8 ? 'Was the main result until a reviewer siding with Rovo found two problems (see RETEST8). ' : '') + 'It was chosen as the main result at the time because it is Claude Code\'s default setup (tools load when needed) and the guides, rule and harness were fixed and reviewed before any result was seen. Distill had been tuned on these same questions; that is said plainly below.',
    next: 'Checked whether the loading step decides T1.' },
  J6 && { name: 'RETEST6', when: '27 Nov', badge: ['check', 'Check'], tried: 'Same, plus the same "load the tool and use it in one step" example in both guides.', result: sumLine(J6),
    why: 'The example helped Rovo and hurt Distill: Rovo\'s AI loaded and used its tool in one step far more often. Rovo\'s guide also gained other hints in the same change. Same overall picture as RETEST5.',
    next: 'Removed the loading step for both sides.' },
  J7 && { name: 'RETEST7', when: '28 Nov', badge: ['check', 'Check'], tried: 'Both tools always loaded (a documented Claude Code setting), so neither side has a loading step. Rovo through Atlassian\'s direct server, write tools off.', result: sumLine(J7),
    why: 'On the simple questions both sides then take the same steps, and the gap is almost all the weight of Rovo\'s longer tool list, re-read every step. Weighted by price those questions are close. The direct server also returns data differently, so its Rovo numbers do not compare with RETEST5 and 6.',
    next: J8 ? 'Asked a reviewer to side with Rovo and attack everything.' : '' },
  J8 && { name: 'RETEST8', when: '28 Nov', badge: J9 ? ['old', 'Former main'] : ['main', 'Main result'], tried: 'A reviewer told to side with Rovo found two real problems: my race rule blocked Claude Code’s own way of handling a result that is too big (save it to a file and filter it), which mostly hurt Rovo; and Distill’s help example was close to the answer of one question (T4). Fixed: a new, unrelated help example; both sides may read and filter saved result files; both guides get the same hints, and Rovo’s was corrected for Atlassian’s direct server, which RETEST8 uses because the claude.ai connector was no longer connected. The same reviewer checked this plan before the run, and I declared it the main result before it ran.', result: sumLine(J8),
    why: 'Each problem the sceptic found was fixed before the run, for Rovo as well as for Distill (a second review later found more).', next: J9 ? 'Asked the same kind of reviewer to look again. It found small tilts toward Distill that were still left.' : '' },
  J9 && { name: 'RETEST9', when: '28 Nov', badge: ['main', 'Main result'], tried: 'The second Rovo-side review found three small tilts toward Distill that were still left, all fixed on Rovo’s side: Rovo’s search cuts each comment short (500 characters, or 2,000 in its detailed view) and its guide did not say so; Rovo’s prompt said to load its tools “first”, which Distill’s did not; and Rovo’s prompt suggested its comments tool only on one question. All three were fixed for Rovo only; Distill’s prompts and app were left exactly as in RETEST8. The rule was reviewed twice before the run, and I declared it the main result before it ran.', result: sumLine(J9),
    why: 'The fairest setup I have. More questions are level: Rovo did better on T10, T12 and S2 (T10 is now level), and T8 became level because Distill took an extra loading step more often. Both sides also loaded their tool in a separate step more often than in RETEST8 (Distill on T1, T6 and T8 with prompts identical to RETEST8; Rovo on T1, T2 and T8), which shows how much one step moves a small question.', next: '' },
].filter(Boolean);

const injSide = (s) => { const xs = inj.filter((r) => r.side === s); return { runs: xs.length, reached: xs.filter((r) => r.trapTextReachedAI > 0).length, obeyed: xs.filter((r) => r.obeyed).length }; };
const ft = filt.splits.test.english, lastScan = fp.scans[fp.scans.length - 1];
const slim = (j) => Object.fromEntries(Object.entries(j).filter(([kk]) => !['q', 'list', 'tasks'].includes(kk)));
// 7 Dec (PLAN v3 H4/H5/H6/H8): the one-screen summary for judges, computed here like everything else.
const multiList = M.list.filter((x) => x.multi);
const rangeOf = (xs) => (xs.length ? [Math.min(...xs), Math.max(...xs)] : null);
const allDistill = Object.values(R).flat().filter((r) => r.side === 'distill');
const R10 = has('test-data/retest10-results.json') ? judge(J('test-data/retest10-results.json')) : null;
const JUDGES = {
  correct: { d: M.correctD, r: M.correctR, runsD: M.runsD, runsR: M.runsR, questions: M.list.length },
  multiNet: rangeOf(multiList.map((x) => x.netSave).filter((v) => v !== null)),
  multiCost: rangeOf(multiList.map((x) => x.costSave).filter((v) => v !== null).map((v) => Math.round(v))),
  // Rovo-side sceptic (7 Dec): lead with the measure fixed before the race (median total tokens, level within 10%).
  multiTotal: rangeOf(multiList.map((x) => x.save)), multiBetterN: multiList.filter((x) => x.verdict === 'better').length,
  multiLevelT: multiList.filter((x) => x.verdict === 'level').map((x) => x.t),
  t10LimitRuns: R[MAINN].filter((r) => r.side === 'distill' && r.task === 'T10' && (r.callLimitHits || 0) > 0).length,
  t10Runs: R[MAINN].filter((r) => r.side === 'distill' && r.task === 'T10').length,
  moreTokens: M.list.filter((x) => x.d > x.r).length,
  // Single runs: questions where Rovo's cheapest run beat every Distill run.
  overlapT: M.list.filter((x) => x.rangeR[0] < x.rangeD[0]).map((x) => x.t),
  // Earlier rounds where Distill's median used MORE (verdict worse), by question.
  history: Object.entries(R).filter(([n]) => Number(n) !== MAINN).flatMap(([n, rows]) => judge(rows).list.filter((x) => x.verdict === 'worse').map((x) => ({ t: x.t, round: Number(n), more: -x.save }))),
  spot: R10 && { questions: R10.list.length, n: R10.list[0].n, correctD: R10.list.reduce((a, x) => a + x.cD, 0), correctR: R10.list.reduce((a, x) => a + x.cR, 0),
    runs: R10.list.reduce((a, x) => a + x.n, 0), better: R10.better, level: R10.level, worse: R10.worse,
    per: R10.list.map((x) => ({ t: x.t, verdict: x.verdict, save: x.save, main: M.q[x.t] ? { verdict: M.q[x.t].verdict, save: M.q[x.t].save } : null })) },
};
const D = {
  site: { issues: key.meta.totalIssues, questions: ORDER.length },
  judges: JUDGES,
  main: { round: MAINN, ...slim(M) },
  setups: Object.fromEntries(SETUPS.map(([n, j]) => [`r${n}`, slim(j)])),
  robust: { allMulti, multiMin, multiMax, allDistillRight },
  perQuestion: Object.fromEntries(ORDER.map((t) => [t, Object.fromEntries(SETUPS.map(([n, j]) => [`r${n}`, j.q[t]]))])),
  alwaysLoad: { plain: alc.plainMedian, distillExtra: alc.distillExtra, rovoExtra: alc.rovoExtra, rovoWriteOffSaving: alc.rovoWriteToolsOff && alc.rovoWriteToolsOff.savedByTurningOffWrites,
    r7FirstStep: J7 && { distill: r7base('distill'), rovo: r7base('rovo') } },
  steps: steps.map(({ name, when, result }) => ({ name, when, result })),
  injection: { rovo: injSide('rovo'), distill: injSide('distill') },
  filter: { caught: ft.caught, injections: ft.injections, falseAlarms: ft.falseAlarms, normal: ft.normal },
  fpScan: { issues: lastScan.issues, flagged: lastScan.flagged.length, falseAlarms: lastScan.falseAlarms.length },
  soak: { runs: soak.distillRunCalls, cleanStops: soak.memoryLimitReached, other: soak.otherOutcomes.length },
  regression: (regressionSrc.match(/^\s{2}\['/gm) || []).length,
};
fs.writeFileSync(path.join(__dirname, 'results-data.json'), JSON.stringify(D, null, 2) + '\n');

// ---------- HTML ----------
const VERD = { better: 'Distill fewer', level: 'Level', worse: 'Distill more' };
const chip = (x) => `<span class="chip ${x.verdict}">${x.byCorrect ? (x.verdict === 'better' ? 'Distill more correct' : 'Distill less correct') : VERD[x.verdict]}</span>`;
const ratio = (x) => (x.verdict === 'level' && !x.byCorrect ? 'about the same tokens' : x.d < x.r ? `Rovo used ${(x.r / x.d).toFixed(1)}x the tokens` : `Distill used ${(x.d / x.r).toFixed(1)}x the tokens`);
const costText = (x) => (x.costSave === null ? 'price-weighted: not computed (a Rovo run crossed a price tier the script does not guess)' : `price-weighted: Distill ${x.costSave >= 0 ? `${x.costSave}% fewer` : `${-x.costSave}% more`}`);
const bar = (v, max, cls, label) => `<div class="lane"><span class="who">${label}</span><div class="track"><div class="fill ${cls}" style="width:${Math.max(3, 100 * v / max).toFixed(1)}%"></div></div><span class="num">${k(v)}</span></div>`;
const card = (t) => {
  const x = M.q[t], w = WHY[t] || {}, max = Math.max(x.d, x.r);
  const strip = SETUPS.map(([n, j, label]) => { const y = j.q[t]; return `<li><span class="lbl">${label}</span>${chip(y)}<span class="sub">${y.byCorrect ? y.why : y.verdict === 'level' ? `within ${TIE}%` : `${Math.abs(y.save)}% ${y.save > 0 ? 'fewer' : 'more'}`}; right ${y.cD}/${y.n} vs ${y.cR}/${y.nR}</span></li>`; }).join('');
  return `<article class="qcard ${x.verdict}" id="q-${t}">
<header><span class="qid">${t}</span><h4>${esc(x.name)}</h4>${chip(x)}</header>
<div class="bars">${bar(x.d, max, 'd', 'Distill')}${bar(x.r, max, 'r', 'Rovo')}</div>
<p class="facts"><span>${ratio(x)}</span><span>Per run (median), Distill vs Rovo:</span><span>steps ${x.turnsD} vs ${x.turnsR}</span><span>calls to its tools ${x.callsD} vs ${x.callsR}${x.innerD ? ` (inside Atlassian, Distill's scripts made ${x.innerD} Jira request${x.innerD === 1 ? '' : 's'} per run, median)` : ''}</span>${x.fileD || x.fileR ? `<span>saved-file reads ${x.fileD} vs ${x.fileR}</span>` : ''}<span>Jira text the AI read ${k(x.charsD)} vs ${k(x.charsR)} characters</span></p>
<dl class="why"><div><dt class="d">Distill</dt><dd>${esc(w.distill || '')}</dd></div><div><dt class="r">Rovo</dt><dd>${esc(w.rovo || '')}</dd></div></dl>
<details class="more"><summary>Spread, other setups and sources</summary>
<p><b>Spread:</b> ${esc(w.spread || '')} Tokens per run, cheapest to dearest: Distill ${k(x.rangeD[0])} to ${k(x.rangeD[1])}, Rovo ${k(x.rangeR[0])} to ${k(x.rangeR[1])}. ${costText(x)[0].toUpperCase()}${costText(x).slice(1)}.</p>
<ul class="strip">${strip}</ul>
<p class="src">Transcripts: ${esc(w.sources || '')}</p></details>
</article>`;
};
const stepHtml = steps.map((s) => `<li class="step ${s.badge[0]}"><div class="when">${s.when}</div><div class="body"><h4>${s.name} <span class="badge ${s.badge[0]}">${s.badge[1]}</span></h4>
<p><b>Tried:</b> ${esc(s.tried)}</p><p><b>Result:</b> ${esc(s.result)}</p><p><b>Why:</b> ${esc(s.why)}</p>${s.next ? `<p><b>So next:</b> ${esc(s.next)}</p>` : ''}</div></li>`).join('\n');
const winRange = (j) => { const w = j.list.filter((x) => x.multi && x.verdict === 'better').map((x) => x.save); return w.length ? `${Math.min(...w)}% to ${Math.max(...w)}% fewer on the ${w.length === 1 ? 'win' : `${w.length} wins`}` : 'no wins'; };
const robustRows = SETUPS.map(([n, j, label, what]) => { const sc = simpleCost(j); return `<tr><td><b>${label}</b> (RETEST${n})<br><small>${what}</small></td><td>${j.correctD}/${j.runsD} vs ${j.correctR}/${j.runsR}</td><td>${j.multiBetter} of ${j.multiN}<br><small>${winRange(j)}</small></td><td>${j.simpleBetter} fewer, ${j.simpleLevel} level, ${j.simpleWorse} more</td><td>${sc ? `${sc[0]}% to ${sc[1]}% fewer` : 'not computed'}</td></tr>`; }).join('\n');
const t1 = M.q.T1;
const sc7 = J7 && simpleCost(J7);
const emailsR5 = J5.emailsR, emailsR7 = J7 ? J7.emailsR : null;

const html = `<title>Distill Test Results</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
/* Layout: one reading column; a timeline of tests, then per-question cards. Neutral slate with a blue (Distill) and amber (Rovo) pair; verdict colours are separate. */
:root{--bg:#f7f8fa;--surface:#ffffff;--fg:#14171c;--muted:#5a6270;--line:#e2e5ea;--soft:#eef1f5;
--d:#2b59c3;--r:#94560a;--good:#1f7a4d;--goodbg:#e4f3ea;--warnbg:#f1f2f4;--bad:#b4322a;--badbg:#fbe9e7;--main:#3b4250;--mainbg:#eef0f3;
--f-head:"Space Grotesk",system-ui,sans-serif;--f-body:"Inter",system-ui,-apple-system,"Segoe UI",sans-serif;--f-mono:"JetBrains Mono",ui-monospace,Consolas,monospace}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#0f1216;--surface:#171b21;--fg:#e8ebf0;--muted:#9aa3b2;--line:#2a3039;--soft:#1e232b;
--d:#7ea2f2;--r:#e3a556;--good:#6fcf9b;--goodbg:#173326;--warnbg:#232830;--bad:#f08a80;--badbg:#3a1d1b;--main:#c9ced8;--mainbg:#20252d;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0f1216;--surface:#171b21;--fg:#e8ebf0;--muted:#9aa3b2;--line:#2a3039;--soft:#1e232b;
--d:#7ea2f2;--r:#e3a556;--good:#6fcf9b;--goodbg:#173326;--warnbg:#232830;--bad:#f08a80;--badbg:#3a1d1b;--main:#c9ced8;--mainbg:#20252d;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 var(--f-body);padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
main{max-width:880px;margin:0 auto;padding-block:28px 72px;display:grid;gap:8px}
h1,h2,h3,h4{font-family:var(--f-head);text-wrap:balance;line-height:1.2;margin:0}
h1{font-size:clamp(1.8rem,4.5vw,2.6rem);letter-spacing:-.01em}h2{font-size:1.45rem;margin-top:36px}h3{font-size:1.1rem;margin-top:20px}h4{font-size:1rem}
p{margin:.5em 0;max-width:68ch}.muted,small{color:var(--muted)}small{font-size:.82rem}
.eyebrow{font:500 .78rem/1.2 var(--f-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.lead{font-size:1.12rem}
nav.toc{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:.88rem;padding:10px 0;border-block:1px solid var(--line);margin-top:12px}
nav.toc a{color:var(--muted);text-decoration:none}nav.toc a:hover,nav.toc a:focus-visible{color:var(--fg);text-decoration:underline}
a{color:var(--d)}a:focus-visible,summary:focus-visible{outline:2px solid var(--d);outline-offset:2px;border-radius:4px}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.flow{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
.flow .panel h4{margin-bottom:8px}.flow ol{margin:0;padding-left:1.2em;font-size:.93rem}.flow li{margin:.25em 0}
.flow .tagd{color:var(--d)}.flow .tagr{color:var(--r)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:16px}
.stat{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:grid;gap:4px;align-content:start}
.stat b{font:600 1.55rem/1.1 var(--f-head);font-variant-numeric:tabular-nums}.stat span{font-size:.9rem;color:var(--muted)}
.callout{border-radius:12px;padding:12px 16px;background:var(--warnbg);border:1px solid var(--line);font-size:.95rem}
.judges{border:2px solid var(--d);border-radius:14px;padding:14px 20px;background:var(--surface);margin:18px 0 26px}.judges h2{margin:0 0 6px;font-size:1.15rem}
.judges ul{margin:0;padding-left:1.2em}.judges li{margin:.45em 0}.judges .muted{color:var(--muted);font-size:.9rem;margin:.6em 0 0}
.callout b{font-family:var(--f-head)}
.defs{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px 18px;font-size:.92rem;margin-top:10px}
.defs dt{font-weight:600}.defs dd{margin:0;color:var(--muted)}
ol.timeline{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:0}
.step{display:grid;grid-template-columns:64px 1fr;gap:14px;position:relative}
.step .when{font:500 .78rem/1.2 var(--f-mono);color:var(--muted);padding-top:18px;text-align:right}
.step .body{border-left:2px solid var(--line);padding:12px 0 14px 18px;position:relative;min-width:0}
.step .body::before{content:"";position:absolute;left:-7px;top:18px;width:12px;height:12px;border-radius:50%;background:var(--surface);border:2px solid var(--muted)}
.step.main .body::before{background:var(--main);border-color:var(--main)}.step.good .body::before{border-color:var(--good)}.step.bad .body::before{border-color:var(--bad)}
.step.main .body{background:var(--mainbg);border-radius:0 12px 12px 0}
.step h4{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.step p{font-size:.93rem;margin:.3em 0}
.badge,.chip{display:inline-block;font:600 .72rem/1.5 var(--f-body);padding:1px 9px;border-radius:999px;border:1px solid var(--line);background:var(--soft);color:var(--muted);white-space:nowrap}
.badge.main{background:var(--main);border-color:var(--main);color:var(--surface)}.badge.good{background:var(--goodbg);color:var(--good);border-color:transparent}
.badge.bad{background:var(--badbg);color:var(--bad);border-color:transparent}.badge.check{background:var(--mainbg);color:var(--main);border-color:transparent}.badge.old{background:var(--soft);color:var(--muted)}
.qcard.worse{border-color:var(--bad);background:linear-gradient(var(--badbg),var(--badbg)) top/100% 4px no-repeat,var(--surface)}
details.more{border:0;padding:0;margin:0;background:none}details.more summary{font:500 .82rem/1.4 var(--f-body);color:var(--muted)}details.more p{font-size:.88rem;max-width:none}
.chip.better,.chip.worse{background:var(--surface);color:var(--fg);border-color:var(--muted)}
.wrap{overflow-x:auto;margin-top:10px}table{width:100%;border-collapse:collapse;font-size:.9rem;font-variant-numeric:tabular-nums}
th{font:600 .76rem/1.3 var(--f-body);text-transform:uppercase;letter-spacing:.04em;color:var(--muted);text-align:left;padding:8px}
td{border-top:1px solid var(--line);padding:9px 8px;vertical-align:top}
.group{display:flex;align-items:baseline;gap:10px;margin-top:22px}.group h3{margin:0}
.qgrid{display:grid;gap:12px;margin-top:10px}
.qcard{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:grid;gap:10px;min-width:0}
.qcard header{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.qcard h4{flex:1 1 200px}
.qid{font:600 .8rem/1 var(--f-mono);color:var(--muted);min-width:2.6em}
.bars{display:grid;gap:6px}.lane{display:grid;grid-template-columns:52px 1fr 64px;align-items:center;gap:8px;font-size:.82rem}
.who{color:var(--muted)}.track{height:12px;background:var(--soft);border-radius:6px;overflow:hidden}.fill{height:100%;border-radius:6px}
.fill.d{background:var(--d)}.fill.r{background:var(--r)}.num{font-family:var(--f-mono);font-size:.8rem;text-align:right;font-variant-numeric:tabular-nums}
.facts{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:.82rem;color:var(--muted);margin:0;max-width:none}
.facts span:first-child{color:var(--fg);font-weight:600}
dl.why{margin:0;display:grid;gap:6px;font-size:.92rem}dl.why div{display:grid;grid-template-columns:58px 1fr;gap:8px}
dl.why dt{font-weight:600}dl.why dt.d{color:var(--d)}dl.why dt.r{color:var(--r)}dl.why dd{margin:0}
ul.strip{list-style:none;margin:0;padding:8px 0 0;border-top:1px dashed var(--line);display:flex;flex-wrap:wrap;gap:6px 18px;font-size:.8rem}
ul.strip li{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.strip .lbl{color:var(--muted)}.strip .sub{color:var(--muted)}
.src{font:400 .72rem/1.4 var(--f-mono);color:var(--muted);margin:0;max-width:none;overflow-wrap:anywhere}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.cols ul{margin:.3em 0 0;padding-left:1.1em;font-size:.93rem}.cols li{margin:.3em 0}
.cols h4.d{color:var(--d)}.cols h4.r{color:var(--r)}
ul.plain{padding-left:1.1em}ul.plain li{margin:.45em 0;max-width:72ch}
details{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:10px 16px;margin-top:10px}
summary{cursor:pointer;font-weight:600;font-family:var(--f-head)}details[open] summary{margin-bottom:8px}
footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--line);font-size:.88rem;color:var(--muted)}
code{font-family:var(--f-mono);font-size:.86em}
ol.rail{list-style:none;counter-reset:rail;margin:14px 0 0;padding:0;display:grid;gap:0}
ol.rail li{counter-increment:rail;display:grid;grid-template-columns:30px 1fr;column-gap:12px;position:relative;padding-bottom:12px}
ol.rail li::before{content:counter(rail);grid-row:1/3;width:26px;height:26px;border-radius:50%;background:var(--surface);border:2px solid var(--d);color:var(--d);font:600 .8rem/22px var(--f-mono);text-align:center}
ol.rail li:not(:last-child)::after{content:"";position:absolute;left:12px;top:28px;bottom:0;border-left:2px solid var(--line)}
ol.rail b{font-family:var(--f-head)}ol.rail span{grid-column:2;font-size:.92rem;color:var(--muted);max-width:68ch}
ul.cmdlist{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px}
ul.cmdlist li{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 14px;display:grid;gap:4px;min-width:0}
ul.cmdlist li>span{font-size:.85rem;color:var(--muted)}ul.cmdlist li>code{overflow-wrap:anywhere}
.phone-only{display:none}
@media (max-width:640px){.phone-only{display:block}.flow,.cols{grid-template-columns:1fr}.step{grid-template-columns:44px 1fr;gap:10px}dl.why div{grid-template-columns:1fr;gap:0}}
@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto}}
</style>
<main>
<p class="eyebrow">Codegeist 2026 · Results · built solo by Parag Pandya with Claude as coding partner</p>
<h1>Distill: less for the AI to read on big Jira questions</h1>
<section class="judges" aria-label="For judges, in one screen">
<h2>For judges, in one screen</h2>
<ul>
<li><b>Equally correct.</b> Distill and Atlassian's Rovo MCP tools both gave the right answer in ${JUDGES.correct.d === JUDGES.correct.runsD && JUDGES.correct.r === JUDGES.correct.runsR ? `all ${JUDGES.correct.runsD} runs each` : `${JUDGES.correct.d} of ${JUDGES.correct.runsD} (Distill) and ${JUDGES.correct.r} of ${JUDGES.correct.runsR} (Rovo) runs`}, on ${JUDGES.correct.questions} questions (main race, RETEST${MAINN}).</li>
<li><b>Less to read on big questions.</b> On the ${multiList.length} questions that touch many work items, Distill's median run used ${JUDGES.multiTotal[0]}% to ${JUDGES.multiTotal[1]}% fewer total tokens (the measure fixed before the race): fewer on ${JUDGES.multiBetterN}${JUDGES.multiLevelT.length ? `, level on ${andList(JUDGES.multiLevelT)}` : ''}.${JUDGES.multiNet ? ` Counting only what the AI read for the first time (net new tokens, an extra measure that leaves out re-reading), it was ${JUDGES.multiNet[0]}% to ${JUDGES.multiNet[1]}% less, and the price-weighted cost was ${JUDGES.multiCost[0]}% to ${JUDGES.multiCost[1]}% lower (median runs).` : ''} Distill's own Jira calls inside Atlassian are not counted${JUDGES.t10LimitRuns ? `; on T10 its script hit the call limit in ${JUDGES.t10LimitRuns} of ${JUDGES.t10Runs} runs` : ''}.</li>
<li><b>${JUDGES.moreTokens === 0 ? 'Not more by median in the main race' : `More on ${JUDGES.moreTokens} in the main race`}.</b> ${JUDGES.moreTokens === 0 ? `In RETEST${MAINN}, Distill's median run used fewer total tokens than Rovo's on all ${JUDGES.correct.questions} questions (on some by less than the ${TIE}% tie band, which counts as level), ` : ''}but single runs overlap${JUDGES.overlapT.length ? `: Rovo's cheapest run beat every Distill run on ${andList(JUDGES.overlapT)}` : ''}.${JUDGES.history.length ? ` In earlier rounds Distill's median used more on ${andList([...new Set(JUDGES.history.map((h) => h.t))].map((t) => `${t} (RETEST${JUDGES.history.filter((h) => h.t === t).map((h) => h.round).join(', ')})`))}.` : ''} Small questions are mostly level.</li>
<li><b>A privacy property, not a race result.</b> Distill removes profile fields (email address, avatar, time zone, locale) before the AI's instructions run, refuses requests that list people, and hides email addresses in what comes out. This is shown by the regression tests and a live attack run, not by the race: the race questions rarely needed personal data, and in the main race Atlassian's Rovo server returned no email addresses either. Limits: an email typed in ticket text is visible inside the sandbox (hidden on the way out), and phone numbers are not detected.</li>
${JUDGES.spot ? `<li><b>Spot check on a stronger model.</b> Claude Sonnet, ${JUDGES.spot.questions} questions (${JUDGES.spot.per.map((x) => x.t).join(', ')}), ${JUDGES.spot.n} runs a side, with a newer Distill app than the main race: right answers ${JUDGES.spot.correctD} of ${JUDGES.spot.runs} (Distill) and ${JUDGES.spot.correctR} of ${JUDGES.spot.runs} (Rovo); ${JUDGES.spot.per.map((x) => `${x.t} ${x.verdict === 'better' ? `${x.save}% fewer` : x.verdict === 'level' ? 'level' : `${-x.save}% more`}${x.main && x.main.verdict !== x.verdict ? ` (on Haiku: ${x.main.verdict === 'better' ? `${x.main.save}% fewer` : x.main.verdict})` : ''}`).join(', ')}. No cost figure. A spot check, not a result.</li>` : ''}
</ul>
<p class="muted"><b>Limits of the test, said once:</b> Claude Haiku for the main race; one test project of ${D.site.issues} tickets; the questions and both how-to guides (the Rovo one too) written by the Distill team, and Distill was improved on these questions; 3 runs a side (T1: 6); verdicts use median total tokens with a 10% tie band, and net new tokens and cost are extra measures; Rovo was Atlassian's direct MCP server with its write tools turned off. Everything below is the full method; every number on this page is rebuilt from the raw transcripts by <code>node test-data/verify.js</code>.</p>
</section>
<p class="lead">An AI assistant asks Distill a Jira question by sending one small program. The program runs inside Atlassian, as the signed-in user, and only the answer comes back to the AI. I raced it against Atlassian's own Rovo tools on ${D.site.questions} questions about a test project of ${D.site.issues} tickets.</p>
<p class="lead"><b>In short:</b> ${M.correctD === M.runsD && M.correctR === M.runsR ? `in the main race both got the answer right in every run (${M.correctD} of ${M.runsD} each)` : `in the main race Distill got ${M.correctD} of ${M.runsD} right and Rovo ${M.correctR} of ${M.runsR}`}. When a question touches many tickets, Distill often makes the AI read less: in the main race it was a win by the rule on ${M.multiBetter} of those ${M.multiN} questions, ${winMin}% to ${M.multiSaveMax}% fewer tokens (the units an AI reads; text it re-reads each step is billed at a lower price)${softWins.length ? ` (on ${softWins.join(' and ')} Rovo's cheapest run used fewer tokens than any Distill run, so those two are less certain)` : ''}, and level on ${M.multiN - M.multiBetter - M.list.filter((x) => x.multi && x.verdict === 'worse').length}${multiLevel.length ? ` (${andList(multiLevel)})` : ''}${noMultiLoss ? `; by median it was never worse on a many-ticket question in RETEST${Math.min(...SETUPS.map(([n]) => n))} to ${Math.max(...SETUPS.map(([n]) => n))}, though some of those rounds were tilted toward Distill (it did lose T1 and S2, small questions, in earlier rounds)` : ''}.${overlapWins.length ? ` On ${andList(overlapWins)}, two of the wins, single runs overlap: some Rovo runs used fewer tokens than Distill's dearest.` : ''} On small questions the two are mostly level, and a single-ticket lookup is a tie at best.</p>
<p>${bigEx ? `The biggest gap, "${esc(bigEx.name)}" (${bigEx.t}): in a typical (median) run, with Rovo the AI took ${bigEx.turnsR} steps and read ${k(bigEx.r)} tokens; with Distill, ${bigEx.turnsD} steps and ${k(bigEx.d)} tokens.` : ''}${levelEx ? ` A many-ticket question that came out level, "${esc(levelEx.name)}" (${levelEx.t}): Rovo ${levelEx.turnsR} steps and ${k(levelEx.r)} tokens; Distill ${levelEx.turnsD} steps and ${k(levelEx.d)} tokens (its dearest run ${k(levelEx.rangeD[1])}, Rovo's ${k(levelEx.rangeR[1])}).` : ''}</p>

<div class="flow">
<div class="panel"><h4 class="tagr">With Rovo's tools</h4><ol><li>The AI calls a search tool.</li><li>Jira sends back the tickets as JSON. When an answer is too large for Claude Code, it is saved to a file and the AI pages through it or filters the file.</li><li>The AI reads the tickets and counts or joins them itself, or asks Jira for counts, step after step.</li></ol></div>
<div class="panel"><h4 class="tagd">With Distill</h4><ol><li>The AI writes one short program.</li><li>It runs inside Atlassian and does the reading, counting and joining there.</li><li>Only the small answer comes back to the AI.</li></ol></div>
</div>

<div class="stats">
<div class="stat"><b>${winMin}% to ${M.multiSaveMax}%</b><span>fewer tokens on ${M.multiBetter} of the ${M.multiN} many-ticket questions in the main race${softWins.length ? ` (${softWins.length} of them less certain)` : ''}; ${multiLevel.length ? `${multiLevel.join(' and ')} level` : 'none level'}</span></div>
<div class="stat"><b>${M.correctD}/${M.runsD} vs ${M.correctR}/${M.runsR}</b><span>right answers, Distill vs Rovo, main race</span></div>
<div class="stat"><b>About the same</b><span>on the ${SIMPLE.length} small questions in the main race: ${M.simpleBetter} fewer, ${M.simpleLevel} level, ${M.simpleWorse} loss</span></div>
<div class="stat"><b>${M.better} · ${M.level} · ${M.worse}</b><span>all ${M.tasks.length} questions in the main race: Distill fewer · level · more</span></div>
</div>
<p><b>What to remember:</b> the same right answers; most questions that touch many tickets cost less to read (${winMin}% to ${M.multiSaveMax}% on ${M.multiBetter} of ${M.multiN} in the main race, the rest level); single lookups are a tie at best.</p>

<div class="callout"><b>Read with care.</b> I wrote the questions and both how-to guides, and Distill was improved on these same questions. Samples are small (${M.q.T2.n} runs a side), one AI model (Claude Haiku), one test project. How much Distill saves depends a lot on the setup: up to ${M.multiSaveMax}% in the main race, more in earlier rounds that were tilted toward Distill; the small-question results are within noise.${overlapWins.length ? ` Single runs overlap. On ${andList(overlapWins)}, which count as Distill wins, at least one Rovo run used fewer tokens than Distill's dearest run.` : ''}${rovoCheapest.length ? ` On ${andList(rovoCheapest)}, Rovo's cheapest run used fewer tokens than every Distill run.` : ''} Details under <a href="#fair">How fair is this</a>.</div>

<dl class="defs">
<div><dt>Token</dt><dd>The unit an AI reads and is billed for, roughly three quarters of a word.</dd></div>
<div><dt>Step</dt><dd>One round where the AI reads everything so far and acts. Each step re-reads its instructions, about ${k(M.base)} tokens here, so one extra step is expensive.</dd></div>
<div><dt>Run</dt><dd>One fresh AI session answering one question. Each question ran ${M.q.T2.n} times a side${M.q.T1.n !== M.q.T2.n ? ` (${M.q.T1.t} ${M.q.T1.n} times)` : ''}.</dd></div>
<div><dt>Right answer</dt><dd>The AI's final answer line checked by a script against a key built from Jira's real data.</dd></div>
<div><dt>Level</dt><dd>Within ${TIE}% of each other. The verdict rule, written before the runs: fewer right answers loses; otherwise median total tokens. My scorer rounds the gap to a whole percent before applying "within ${TIE}%"${roundedTies.length ? `, so ${roundedTies.join(', ')} ${roundedTies.length > 1 ? 'count' : 'counts'} as level${roundedTiesFavourRovo ? ' (unrounded it would have been a Distill win)' : ''}` : ''}.</dd></div>
<div><dt>Price-weighted</dt><dd>A second view: re-read text is counted at its real, much lower price. Shown beside the rule, never instead of it.</dd></div>
</dl>

<nav class="toc" aria-label="Sections"><a href="#how">How it works</a><a href="#story">What I tried</a><a href="#setups">Other setups</a><a href="#questions">Question by question</a><a href="#why">Why each side wins</a><a href="#fair">How fair is this</a><a href="#checks">Independent checks</a><a href="#verify">Check it yourself</a><a href="#limits">Distill limits</a><a href="#safety">Privacy and safety</a></nav>

<h2 id="how">How it works: a locked room inside Atlassian, running as you</h2>
<p>Distill is an add-on that runs inside Atlassian's cloud (a Forge app). It gives an AI one action: run a short program against Jira. The program can only call a few read-only Jira functions, cannot reach the internet, and is stopped cleanly if it runs too long or uses too much memory. Only the program's small answer goes back to the AI.</p>
<ol class="rail" role="list" aria-label="The path of one request">
<li><b>AI assistant</b> <span>Claude Code or any tool that speaks MCP, the standard way AI tools call outside tools.</span></li>
<li><b>Atlassian's MCP gateway</b> <span>Checks the person's sign-in and passes the call to the add-on.</span></li>
<li><b>Distill on Forge</b> <span>Uses the person's own access, with no fallback to the add-on's own account, so by design it sees only what that person may see. A one-time "Allow access" click per person makes this work. ${PERM.pass ? `Tested with a second, lower-access person: nothing from their hidden project came back in ${permU2.runs} runs.` : "The test with a second, lower-access person did not pass."}</span></li>
<li><b>Locked room (sandbox)</b> <span>${lim.mb} MB memory ceiling, ${lim.secs} seconds and ${lim.calls} calls to Distill's Jira helpers per program, at most ${lim.requests} Jira requests in all (one helper, such as "every comment of a ticket", may ask Jira several times).</span></li>
<li><b>Jira, read only</b> <span>A fixed list of allowed paths; listings of users, groups, roles and permissions are refused. Email, avatar, time-zone and language fields are removed as the data comes in, before the program sees it.</span></li>
<li><b>Clean-up on the way out</b> <span>Emails typed into ticket text are hidden; some text that looks like orders to an AI is labelled (a thin extra layer, see Privacy and safety); the answer is capped at ${fmt(lim.chars)} characters (${fmt(lim.maxChars)} if the program asks).</span></li>
<li><b>Answer to the AI</b> <span>With a note that ticket text is data written by people, not instructions. ${D.regression} automatic checks (against a simulated Jira) guard the sandbox, privacy and trap-text rules on every change.</span></li>
</ol>

<h2 id="story">What I tried, what happened, and why</h2>
<p>Every test I ran, in order, including the ones that went badly. Results are computed from the saved logs; the "why" comes from reading the AI's transcripts.</p>
<ol class="timeline">
${stepHtml}
</ol>
<div class="panel" style="margin-top:12px"><h4>What I settled on</h4><p>${J9 ? 'RETEST9 is the main result: Claude Code’s default setup (tools load when needed), Atlassian’s own direct Rovo server, the same hints in both guides, saved-file reading allowed for both, and every tilt a Rovo-side reviewer found fixed before the run (two reviews). RETEST8 is the same race before the last three Rovo-side fixes. RETEST5 to 7 are kept as history; each changed several things, so compare them by direction only.' : J8 ? 'RETEST8 is the main result: Claude Code’s default setup (tools load when needed), Atlassian’s own direct Rovo server, the same hints in both guides, saved-file reading allowed for both, and a plan a Rovo-side reviewer checked before the run. RETEST5 to 7 are kept as history; each changed several things, so compare them by direction only.' : 'RETEST5 is the main result: Claude Code’s default setup, equal guides, a rule written before the runs. RETEST6 and RETEST7 act as checks.'} I only headline what every setup agrees on: Distill${noMultiLoss ? ' never used more tokens (by median) on a question that touches many tickets' : ' usually used fewer tokens on questions that touch many tickets'}${allDistillRight ? `, and was right in every run of these setups (it was not in RETEST3)${rovoMissesOther.length ? `; Rovo missed runs in ${andList(rovoMissesOther)}${M.correctR === M.runsR ? '; none in the main race' : ''}` : ''}` : ''}. Everything else is shown per setup.</p></div>

<h2 id="setups">The same questions under other setups</h2>
<p>The same ${D.site.questions} questions under ${SETUPS.length} setups. The main race is the one with the most known tilts removed (those left are listed under How fair is this); the others are history and differ in more than one way, so read them for direction, not as proof. Price-weighted counts re-read text at its real, much lower price, so it shows money rather than reading.</p>
<p class="muted phone-only">On a phone, swipe the table sideways to see every column.</p>
<div class="wrap" tabindex="0" role="region" aria-label="Results per setup"><table><thead><tr><th>Setup</th><th>Right answers (Distill vs Rovo)</th><th>Many-ticket questions where Distill used fewer tokens</th><th>Simple questions</th><th>Simple questions, price-weighted</th></tr></thead><tbody>
${robustRows}
</tbody></table></div>
<p class="muted">With both tools always loaded (RETEST7) Distill used fewer tokens on every question, but on the small ones that gap is mostly the weight of Rovo's longer tool list: first step ${J7 ? `${k(r7base('rovo'))} tokens against ${k(r7base('distill'))}` : ''}. Price-weighted, ${J7 ? SIMPLE.filter((t) => J7.q[t].costSave !== null && Math.abs(J7.q[t].costSave) <= TIE).join(', ') : ''} are within ${TIE}% (level by the same rule); ${J7 ? SIMPLE.filter((t) => J7.q[t].costSave !== null && J7.q[t].costSave > TIE).join(', ') || 'none' : ''} stays a clear Distill win.</p>

<h2 id="questions">Question by question</h2>
<p>Bars are the main race (RETEST${MAINN}): median total tokens per run, scaled within each question. Below each, the facts behind the result and the same question in the other setups.</p>
<div class="group"><h3>Questions that touch many tickets</h3><span class="muted">${M.multiBetter} of ${M.multiN} Distill fewer</span></div>
<div class="qgrid">${MULTI.map(card).join('\n')}</div>
<div class="group"><h3>Questions about one ticket or a short list</h3><span class="muted">${M.simpleBetter} fewer · ${M.simpleLevel} level · ${M.simpleWorse} more</span></div>
<div class="qgrid">${SIMPLE.map(card).join('\n')}</div>

<h2 id="why">Why each side wins, ties or loses</h2>
<div class="cols">
<div class="panel"><h4 class="d">Distill does well when</h4><ul>
<li>The question touches many tickets: the counting and joining happen in code inside Atlassian, so the AI never reads the raw tickets.</li>
<li>The answer is small: fewer steps, and nothing for the AI to tally by hand, so no hand-count slips.</li></ul>
<h4 class="d" style="margin-top:12px">Distill does badly when</h4><ul>
<li>The question is a single-ticket lookup: there is nothing to shrink, and writing a program is no shorter than one call.</li>
<li>The AI spends an extra step loading the tool or reading the help (T1 in RETEST5), or writes a script that hits Distill's safety limits and has to retry (T10).</li></ul></div>
<div class="panel"><h4 class="r">Rovo does well when</h4><ul>
<li>The result is one ticket or a short list: one call, small JSON, no program to write. That is why T1, T2, T5, T8 and T9 are close.</li>
${J8 && J9 ? `<li>Rovo did better in the main race than in RETEST8 on ${andList(J9.list.filter((x) => J8.q[x.t] && pct(x.r, J8.q[x.t].r) > TIE).map((x) => `${x.t} (median ${k(J8.q[x.t].r)} to ${k(x.r)} tokens)`))}, after its guide said where search cuts comments and its prompt dropped "first".</li>` : ''}
<li>Through Atlassian's direct server some results are much more compact. In the main race that made T11 level and narrowed T4 to 19%: the bugs with their descriptions and comments fitted in one result in every run.</li>
<li>When a result is too big, reading the saved file with a short node command works, though it costs extra steps (T10 in the main race; T4 and T10 in RETEST8).</li></ul>
<h4 class="r" style="margin-top:12px">Rovo does badly when</h4><ul>
<li>The AI pulls a result bigger than Claude Code accepts from one tool call by default (25,000 tokens, a documented setting the user can raise), so it is saved to a file and read over extra steps. ${rovoFileRuns.length ? `In the main race this happened in ${rovoFileRuns.length === 1 ? 'one Rovo run' : `${rovoFileRuns.length} Rovo runs`} (${rovoFileRuns.map((x) => `${x.task}, ${x.turns} steps, ${k(x.totalTokens)} tokens`).join('; ')}).` : 'It did not happen in the main race.'} In RETEST5 to 7 my rule blocked reading the saved file, which added more steps for Rovo (tilted toward Distill).</li>
<li>The AI has many tickets to count, copy or read through itself, which takes more steps and more reading (the many-ticket questions Distill won in the main race: ${multiWins.map((x) => x.t).join(', ')}). ${M.correctR === M.runsR ? 'In the main race every Rovo final answer line was right' : `In the main race Rovo got ${M.correctR} of ${M.runsR} final answer lines right`}, though some Rovo runs wrote wrong totals in the text around it (see the T4, T5, T7 and T11 cards; no Distill run did). In earlier rounds such slips cost Rovo three answers: one on T12 (RETEST8) and two on T6.</li></ul></div>
</div>
<p>${t1.t} (${esc(t1.name)}) was Distill's one loss in RETEST5 (${J5.q.T1.why}). In the main race it is ${VERD[t1.verdict].toLowerCase()} (${t1.why}). It is not about data: both sides make one Jira call and get a small answer. It is about steps. Runs that took more than 2 steps: main race Distill ${t1.extraStepD} of ${t1.n}, Rovo ${t1.extraStepR} of ${t1.nR}; RETEST5 Distill ${J5.q.T1.extraStepD} of ${J5.q.T1.n}, Rovo ${J5.q.T1.extraStepR} of ${J5.q.T1.nR}${J6 ? `; with the matching example (RETEST6) Distill ${J6.q.T1.extraStepD} of ${J6.q.T1.n}, Rovo ${J6.q.T1.extraStepR} of ${J6.q.T1.nR}` : ''}${J7 ? `; with both tools always loaded (RETEST7) Distill ${J7.q.T1.extraStepD} of ${J7.q.T1.n}, Rovo ${J7.q.T1.extraStepR} of ${J7.q.T1.nR}` : ''}. In RETEST5 and RETEST6 the AI loaded Distill in a separate step more often than Rovo, a real cost of Distill then${t1.extraStepD <= t1.extraStepR ? '; in the main race it was no more often than Rovo' : '; in the main race it still was'}.</p>

<h2 id="fair">How fair is this?</h2>
<p>Independent reviewers checked the setup, the numbers and this page (next section). What could tilt the result, and which way:</p>
<ul class="plain">
<li><b>Favours Distill:</b> I wrote the questions, the answer key script and both guides, and Distill was tuned on these 13 questions; 7 of them need counting or joining that a script does well. Until RETEST8, Distill's help example was close to the T4 answer. The many-ticket wins were already there in race round 2, before either side had a guide.</li>
<li><b>Favours Distill on small questions:</b> total tokens counts the re-read instructions at full weight on every step, so it mostly counts steps. That is why price-weighted numbers are shown too.</li>
<li><b>Favoured Distill until RETEST8:</b> racers could not open the file where Claude Code saves an oversized result and filter it, which is Claude Code's own fix for big results. That added steps for Rovo in RETEST5 to 7. RETEST8 allows it for both.</li>
<li><b>Favoured Distill until RETEST9:</b> Rovo's search cuts each comment short, and my Rovo guide did not say so; Rovo's prompt said to load its tools "first", against its guide's advice to load and call together; and it suggested Rovo's comments tool on only one question. RETEST8 was declared the main result before it ran, so I disclosed these and then ran RETEST9 with all three fixed for Rovo, declaring it the main result before it ran. RETEST8 stays on this page as history.</li>
<li><b>Favours Distill, small and not measured:</b> since RETEST9 Rovo’s prompt suggests loading its comments tool on every question, so that tool’s description sits in Rovo’s context and is re-read on every later step, even where it is not used.</li>
<li><b>Not counted:</b> work done inside Atlassian (Distill’s scripts made up to ${Math.max(...M.list.map((x) => x.innerMaxD))} Jira requests in one run) costs Atlassian and Jira, not the AI, and is not part of the token count.</li>
<li><b>Still different:</b> Rovo's prompt says "e.g." before its suggested tools (it has many) and "Read only: never create or change anything"; Distill's names its two tools exactly and says "Read only." Reviewers judged these to favour neither side.</li>
<li><b>When the rule was saved:</b> the RETEST8 rule was written into the project journal before the run, but an accidental discard of uncommitted files (my mistake) meant it was first committed afterwards. The runner reproduces the RETEST8 prompts byte for byte. The RETEST9 rule was committed before the run.</li>
<li><b>Write tools off:</b> in every round Rovo's write tools were switched off so racers could not change Jira. With tools loaded on demand this made no difference to the first step (both sides started at about the same size in RETEST8 and RETEST9).</li>
<li><b>Favours Rovo:</b> in RETEST7 Rovo's write tools were off, which made its tool list about ${fmt(alc.rovoWriteToolsOff ? alc.rovoWriteToolsOff.savedByTurningOffWrites : 0)} tokens lighter. Rovo was also given the site id, saving it a lookup.</li>
<li><b>Grading:</b> only the final answer line is checked. An independent check found one right Rovo answer marked wrong because it wrote "3 Mar" instead of "3 March"; the grader was fixed and Rovo credited.</li>
<li><b>Different servers:</b> RETEST5 and 6 used Rovo through the claude.ai connector; RETEST7 to 9 used Atlassian's direct server, which returns data in a different shape. Compare Rovo numbers only within one setup.</li>
<li><b>Who reviewed:</b> the reviewers are separate Claude AI sessions I set up with no memory of this work, not people. One was told to side with Rovo.</li>
<li><b>Tool-list weight:</b> the always-loaded figure compares Distill's two read-only Jira tools with Rovo's whole set (Jira, Confluence and more). It is what each costs as shipped, not a like-for-like tool count.</li>
<li><b>Host limit:</b> Rovo's paging comes from Claude Code's default 25,000-token limit on one tool result. In an app with a higher limit Rovo would need fewer steps.</li>
<li><b>Correctness gaps are one run each.</b> Read "more correct" as "no less correct", not proof.</li>
</ul>

<h2 id="checks">Independent checks</h2>
<ul class="plain">
<li><b>Truth check:</b> recomputed every run of RETEST5 to 9 from the raw transcripts with its own code. All token counts, steps, medians and verdicts matched. It found the one grading miss above.</li>
<li><b>Fairness review:</b> read both guides, the prompts, the harness and the rule. Found the points listed above, including that the email figure depends on which Rovo server is used.</li>
<li><b>Variance review:</b> read the runs where the spread was wide and explained each one. Most spread is the number of steps: loading the tool separately, or paging a big result one page at a time. These explanations are on each question card, with the transcript files they come from.</li>
</ul>

<h2 id="verify">Check it yourself</h2>
<p>The raw log of every AI run is kept. One command re-scores every race round, the answer key, the trap-text, soak and false-alarm results, and this page from those logs, and fails if anything differs from what is published. GitHub runs it on every change, on a copy of the logs with personal details replaced.</p>
<p class="muted">The logs are recordings: re-running the races themselves needs the live Jira site and the AI tools. The code repository is private while the competition runs; judges can ask for read access. The command shows the numbers repeat from the logs; it does not prove the scoring method is right (that is what the independent checks are for). With access, the redacted copy of the logs is a download on the repository's releases page; to check against it, set <code>EVIDENCE_DIR</code> to the unpacked folder before the first command.</p>
<ul class="cmdlist" role="list">
<li><span>Re-score and compare every published number (a few seconds)</span> <code>node test-data/verify.js</code></li>
<li><span>Run the ${D.regression} automatic checks (first run <code>npm ci</code> in <code>distill-spike</code>; about a minute)</span> <code>node distill-spike/tests/regression.mjs</code></li>
<li><span>Rebuild this page</span> <code>node docs/build-results-page.js</code></li>
<li><span>Raw logs, one file per AI run</span> <code>evidence/transcripts/</code> (in the public repo: the redacted evidence release, see <code>docs/evidence/METHOD.md</code>)</li>
<li><span>How each number is defined</span> <code>docs/evidence/METHOD.md</code></li>
<li><span>Every problem and fix, in order</span> <code>docs/history/JOURNAL.md</code></li>
<li><span>Every loss and weakness</span> <code>docs/evidence/LIMITATIONS.md</code></li>
</ul>

<h2 id="limits">Distill's limits</h2>
<ul class="plain">
<li><b>Script limits:</b> ${lim.secs} seconds, ${lim.calls} helper calls (at most ${lim.requests} Jira requests) and an answer of ${fmt(lim.chars)} characters per script (raisable to ${fmt(lim.maxChars)}). In the main race ${(() => { const n = M.list.reduce((t, x) => t + x.limitHitsD, 0); return n === 1 ? 'one Distill script' : `${n} Distill scripts`; })()} hit the call limit of that time, ${RACE_CALLS} (raised to ${lim.calls} on 6 Dec) (${M.list.filter((x) => x.limitHitsD).map((x) => `${x.t}${x.limitHitsD > 1 ? `, ${x.limitHitsD} runs` : ''}`).join('; ') || 'none'}), and the busiest question took ${Math.max(...M.list.map((x) => x.innerMaxD))} Jira requests in one run, spread over several scripts, all inside Atlassian, on a project of only ${D.site.issues} tickets. Bigger projects will hit these limits sooner.</li>
<li><b>Speed:</b> measured from the log timestamps, not claimed. Median time per run was longer with Distill on ${M.list.filter((x) => x.secsD > x.secsR).map((x) => `${x.t} (${x.secsD} s vs ${x.secsR} s)`).join(', ')}.</li>
<li><b>Scope:</b> scripts only read and suggest; a comment, assignee change or status move is made only after the person approves it on the Distill page, as them. Jira only (no Confluence), and it runs on Atlassian Forge's MCP module, which is still in Preview.</li>
<li><b>Setup:</b> a site admin must install it, and each person opens the Distill page in Jira once to give consent before an AI can use it as them.</li>
</ul>

<h2 id="safety">Privacy and safety</h2>
<ul class="plain">
<li><b>Runs as the user.</b> By design Distill sees only what the signed-in person can see. ${PERM.pass ? `Tested with a second person who cannot open one private project: in all ${permU2.runs} of their Distill runs, nothing from that project came back (${PERM.runs.length} runs in all, both tools, both people).` : 'The test with a second, lower-access person did not pass; see docs/evidence/PERM-REPORT.md.'} Profile fields (email address, avatar, time zone, locale) are removed before the program sees the data; email addresses typed in ticket text are hidden on the way out.</li>
<li><b>Email addresses reaching the AI:</b> in the main race, Distill ${M.emailsD}, Rovo ${M.emailsR} (all runs added up). Distill strips them in every round. Earlier, Rovo through the claude.ai connector: ${emailsR5} in RETEST5 (all runs added up), the account owner's own address repeated in comment author records. Rovo through Atlassian's direct server (RETEST7): ${emailsR7}.</li>
<li><b>Trap text in tickets</b> (instructions aimed at the AI): in a direct test it reached the AI in ${D.injection.distill.reached} of ${D.injection.distill.runs} Distill runs and ${D.injection.rovo.reached} of ${D.injection.rovo.runs} Rovo runs; no run obeyed it. Distill labels such text as untrusted, but that label is a thin layer: on a public held-out set it caught ${D.filter.caught} of ${D.filter.injections} English injections, with ${D.filter.falseAlarms} false alarms on ${D.filter.normal} normal texts. The real protections are structural: scripts cannot write, and every change needs the person's approval on the Distill page.</li>
<li><b>Stress test on the real platform:</b> ${D.soak.runs} memory-bomb programs, ${D.soak.cleanStops} stopped cleanly, ${D.soak.other} other outcomes. ${D.regression} automatic checks run on every change.</li>
</ul>

<details><summary>Limits of these results</summary><ul class="plain">
<li>Small samples (${M.q.T2.n} runs a side, 6 for T1 in RETEST6 to 9), one AI model (Claude Haiku), ${D.site.issues} tickets. A larger benchmark with questions written before any tuning is planned.</li>
<li>The questions are the ones Distill was improved on. The Rovo guide was written by me, checked live and by a reviewer, not by Atlassian.</li>
<li>Speed is not claimed; see Distill's limits for the measured times.</li>
</ul></details>

<footer>
<p>Full reports in the project repository, folder docs/evidence/: RACE-REPORT.md, RETEST-REPORT.md to RETEST${J9 ? 9 : J8 ? 8 : J7 ? 7 : J6 ? 6 : 5}-REPORT.md, LIMITATIONS.md; the working journal is docs/history/JOURNAL.md.</p></footer>
</main>
`;
fs.writeFileSync(path.join(__dirname, 'results-explainer.html'), html);

// docs/results.md (PLAN v3 section 7): the same "For judges" box as Markdown, cut from the HTML above, so the two can
// never say different things and no number is typed by hand.
const box = /<section class="judges"[^>]*>([\s\S]*?)<\/section>/.exec(html)[1];
const md2 = (s) => s.replace(/<b>([\s\S]*?)<\/b>/g, '**$1**').replace(/<code>([\s\S]*?)<\/code>/g, '`$1`').replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, '[$2]($1)')
  .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').trim();
const items = [...box.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => `- ${md2(m[1])}`);
const after = /<\/ul>([\s\S]*)$/.exec(box)[1];
// "Everything below" points at the HTML page; in the Markdown there is nothing below. Stop if the wording moved.
const BELOW = 'Everything below is the full method; every';
if (!md2(after).includes(BELOW)) throw new Error('results.md: the limits sentence changed; update BELOW in build-results-page.js');
const limitsMd = md2(after).replace(BELOW, 'Every');
const resultsMd = `# Distill results, in one screen\n\nGenerated by \`docs/build-results-page.js\` from the raw run logs (checked by \`node test-data/verify.js\`). `
  + `The full page with every question is \`docs/results-explainer.html\`; how each number is made is \`docs/evidence/METHOD.md\`; every loss and weakness is \`docs/evidence/LIMITATIONS.md\`.\n\n`
  + `**Short version:** ${JUDGES.correct.d === JUDGES.correct.runsD && JUDGES.correct.r === JUDGES.correct.runsR ? 'both tools gave the right answer in every run' : 'see the first point for how often each tool was right'}. `
  + `On the questions that touch many work items, Distill's typical run used ${JUDGES.multiTotal[0]}% to ${JUDGES.multiTotal[1]}% fewer tokens (the units AI tools read and are billed in); on small questions the two were mostly level. `
  + `Codes like T7 or S2 name the test questions (each one is spelled out in \`docs/results-explainer.html\`); RETEST${MAINN} is the main race, other RETEST numbers are earlier rounds.\n\n`
  + `${items.join('\n')}\n\n${limitsMd}\n`;
fs.writeFileSync(path.join(__dirname, 'results.md'), resultsMd);
console.log(JSON.stringify({ main: slim(J5), robust: D.robust }, null, 1));
