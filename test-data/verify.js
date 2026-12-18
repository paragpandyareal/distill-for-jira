// Rebuilds every published number from the raw transcripts in evidence/ and checks it matches the committed files.
// Run from anywhere: node test-data/verify.js   (CI runs it on every push). Exit code 1 means a mismatch.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = ['test-data/answer-key.json', 'test-data/race-results.json', 'docs/evidence/RACE-REPORT.md', 'test-data/retest-results.json', 'docs/evidence/RETEST-REPORT.md', 'test-data/retest2-results.json', 'docs/evidence/RETEST2-REPORT.md', 'test-data/retest3-results.json', 'docs/evidence/RETEST3-REPORT.md', 'test-data/retest4-results.json', 'docs/evidence/RETEST4-REPORT.md', 'test-data/retest5-results.json', 'docs/evidence/RETEST5-REPORT.md', 'test-data/retest6-results.json', 'docs/evidence/RETEST6-REPORT.md', 'test-data/retest7-results.json', 'docs/evidence/RETEST7-REPORT.md', 'test-data/retest8-results.json', 'docs/evidence/RETEST8-REPORT.md', 'test-data/retest9-results.json', 'docs/evidence/RETEST9-REPORT.md', 'test-data/retest10-results.json', 'docs/evidence/RETEST10-REPORT.md', 'test-data/always-load-cost.json', 'test-data/filter-public-results.json', 'test-data/injection-results.json', 'test-data/fp-scan-results.json', 'test-data/first-try-results.json', 'docs/evidence/FIRST-TRY-REPORT.md', 'test-data/perm-results.json', 'docs/evidence/PERM-REPORT.md',
  'evidence/forge-logs/soak-2026-11-27-summary.json', 'docs/results-data.json', 'docs/results-explainer.html', 'docs/results.md'];
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
// builtAt is the time the key was rebuilt, so it always differs; everything else must match exactly.
const norm = (f, t) => (f.endsWith('answer-key.json') ? t.replace(/"builtAt": "[^"]*"/, '"builtAt": "-"') : t);
const before = Object.fromEntries(files.map((f) => [f, read(f)]));
const raw = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(root, f))]));
const run = (script, args = []) => execFileSync(process.execPath, [path.join(__dirname, script), ...args], { cwd: __dirname, stdio: 'pipe' });
// EVIDENCE_DIR lets CI use the redacted evidence from a private release instead of evidence/ in the repo.
const evidenceDir = process.env.EVIDENCE_DIR || path.join(root, 'evidence');
console.log(`evidence: ${evidenceDir}`);
const sub = path.join(evidenceDir, 'transcripts', 'subagents');
try { // a scorer that crashes must not leave rebuilt files behind (cold review 9 Dec)
run('build-answer-key.js', [path.join(sub, 'agent-acec110d64296eb05.jsonl'), path.join(sub, 'agent-a61a5ecd76fecf9cd.jsonl')]);
run('score-race.js', [sub]);
run('analyze-race.js');
run('score-retest.js', [sub, '1']);
run('score-retest.js', [sub, '2']); // fair retest: both racers had an equal guide
run('score-retest.js', [sub, '3']); // after v2.14 (S2 only)
run('score-retest.js', [sub, '4']); // after v2.15 readTicket (S2 only)
run('score-retest5.js', [path.join(evidenceDir, 'transcripts', 'print-mode'), '5']); // fair re-race of all 13 questions, claude -p
run('score-retest5.js', [path.join(evidenceDir, 'transcripts', 'print-mode-retest6'), '6']); // same, batched example in both guides
run('score-always-load.js', [path.join(evidenceDir, 'transcripts', 'always-load-cost')]); // what alwaysLoad costs each side
run('score-retest5.js', [path.join(evidenceDir, 'transcripts', 'print-mode-retest7'), '7']); // both tools always loaded (reads always-load-cost.json, so runs after it)
run('score-retest5.js', [path.join(evidenceDir, 'transcripts', 'print-mode-retest8'), '8']); // former main result (after the first Rovo-side sceptic)
run('score-retest5.js', [path.join(evidenceDir, 'transcripts', 'print-mode-retest9'), '9']); // main result: the last Rovo-side tilts removed
run('score-retest5.js', [path.join(evidenceDir, 'transcripts', 'print-mode-retest10'), '10']); // Sonnet spot check (7 Dec), a spot check, not a result
run('score-first-try.js', [evidenceDir]); // S3: how often the first script or call fails, both sides
run('score-perm.js', [evidenceDir]); // plan item 4: what a second, less privileged user sees (permission proof)
run('score-injection.js', [sub]); // trap-text baseline, 3 runs per side
run('score-soak.js', [path.join(sub, 'agent-aea4aafe513ee2e7a.jsonl'), path.join(root, 'evidence', 'forge-logs', 'soak-2026-11-27-summary.json')]);
run('extract-fp-scan.js', [path.join(evidenceDir, 'transcripts', 'main-session-2026-11-27b.jsonl')]); // live false-alarm scan
run('score-filter-public.js'); // trap-text filter on the public deepset set (no transcripts needed)
execFileSync(process.execPath, [path.join(root, 'docs', 'build-results-page.js')], { cwd: root, stdio: 'pipe' }); // results page
} catch (e) { for (const f of files) fs.writeFileSync(path.join(root, f), raw[f]); console.error('A scorer failed; every committed file was put back.'); throw e; }
let bad = 0;
for (const f of files) {
  const same = norm(f, read(f)) === norm(f, before[f]);
  console.log(`${same ? 'MATCH   ' : 'MISMATCH'} ${f}`);
  if (!same) bad++;
  if (process.env.WRITE !== '1') fs.writeFileSync(path.join(root, f), raw[f]); // leave the committed file untouched (WRITE=1 keeps the rebuilt files, after a scorer change)
}
// D3: the headline numbers in README, JUDGE-GUIDE and DEVPOST must match the rebuilt results (test-data/check-claims.js).
try { console.log(String(execFileSync(process.execPath, [path.join(__dirname, 'check-claims.js')], { cwd: root, stdio: 'pipe' })).trim()); }
catch (e) { console.log(String(e.stdout || e.message).trim()); bad++; }
console.log(bad ? `${bad} file(s) differ from what the raw transcripts produce` : 'All published numbers rebuild exactly from the raw transcripts.');
process.exit(bad ? 1 : 0);
