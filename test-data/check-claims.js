// D3 (PLAN v3): every headline number in the texts strangers read (README, JUDGE-GUIDE, DEVPOST, SKILL) is checked
// against docs/results-data.json, which verify.js rebuilds from the raw transcripts. A number that is not listed here
// as a claim fails the check, so nothing typed by hand can drift. Run: node test-data/check-claims.js (verify.js runs it).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const D = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'results-data.json'), 'utf8'));
const J = D.judges;
const T7 = D.perQuestion.T7[`r${D.main.round}`];
const fmt = (n) => n.toLocaleString('en-US');
const src = fs.readFileSync(path.join(root, 'distill-spike', 'src', 'sandbox.js'), 'utf8');
const idx = fs.readFileSync(path.join(root, 'distill-spike', 'src', 'index.js'), 'utf8');
const num = (re, s, what) => { const m = re.exec(s); if (!m) throw new Error(`cannot find ${what} in the app code`); return Number(m[1]); };
const LIMIT = {
  calls: num(/MAX_CALLS\s*=\s*(\d+)/, src + idx, 'MAX_CALLS'),
  requests: num(/MAX_REQUESTS\s*=\s*(\d+)/, src + idx, 'MAX_REQUESTS'),
};

if (J.spot.correctD !== J.spot.runs || J.spot.correctR !== J.spot.runs) throw new Error('spot check: not every run was right; the DEVPOST sentence must change');
if (J.spot.per.some((x) => x.verdict === 'worse')) throw new Error('spot check: a question was worse; the DEVPOST sentence must change');
// Each claim: the exact words that must appear in the file, built from computed values.
const claims = {
  'DEVPOST.md': [
    `On ${D.site.questions} questions about a ${D.site.issues}-item test project with Claude Haiku, **both sides were right in all ${J.correct.runsD} runs each**`,
    `**${J.multiTotal[0]}% to ${J.multiTotal[1]}% fewer tokens** (fewer on ${J.multiBetterN}, level on ${J.multiLevelT.length})`,
    `handed back ${fmt(T7.charsR)} characters`,
    `${fmt(T7.charsD)} characters came back instead of ${fmt(T7.charsR)}`,
    `${D.main.multiN} questions that touch many work items`,
  ],
  'README.md': [
    `on ${D.site.questions} questions about a ${D.site.issues}-ticket test project`,
    `${fmt(T7.charsD)} characters came back to the AI instead of ${fmt(T7.charsR)}`,
    `${LIMIT.calls} calls and at most ${LIMIT.requests} Jira requests`,
  ],
  'JUDGE-GUIDE.md': [
    `${LIMIT.calls} calls and at most ${LIMIT.requests} Jira requests`,
    `on ${D.site.questions} questions`,
  ],
};
// A number next to a unit, a % or 'of N' is a result unless a claim above holds exactly that phrase or it is a
// fixed fact listed here (limits in the code, setup steps). Bare numbers (dates, versions, step numbers) are not scanned.
const FREE = ['20 seconds', '10 minutes', '8,000 characters', '64 MB', '30 days', '24 hours', '20 s',
  '0 work items', // Jira's own message in JUDGE-GUIDE step 4, not a result
  '2 minutes']; // setup waits (install, practice data) timed by the independent judge-guide run, 12 Dec
const UNIT = /(\d[\d,]*(?:\.\d+)?)(?:\s?%|x\b|\s+of\s+\d[\d,]*|\s+(?:questions?|runs?|calls?|requests?|tickets?|tokens|characters|work items?|seconds|minutes|hours|days|KB|MB|fewer|less|more|lower)\b)/g;

let bad = 0;
for (const [file, want] of Object.entries(claims)) {
  // The working Devpost draft is not in the public copy; anywhere else a missing file is an error.
  if (file === 'DEVPOST.md' && !fs.existsSync(path.join(root, file)) && fs.existsSync(path.join(root, 'docs', 'evidence', 'METHOD.md')) && !fs.existsSync(path.join(root, 'PLAN.md'))) continue;
  const text = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n').replace(/\s+/g, ' ');
  for (const w of want) if (!text.includes(w)) { console.log(`MISSING  ${file}: "${w}"`); bad++; }
  // Any other number next to a unit must come from a claim above, phrase and all.
  const prose = text.replace(/https?:\/\/\S+/g, '').replace(/`[^`]*`/g, '');
  for (const m of prose.matchAll(UNIT)) {
    const phrase = m[0].replace(/\s+/g, ' ');
    if (!want.some((w) => w.includes(phrase)) && !FREE.includes(phrase)) { console.log(`UNCHECKED ${file}: "${phrase}" ("${prose.slice(Math.max(0, m.index - 40), m.index + 40)}")`); bad++; }
  }
}
console.log(bad ? `${bad} claim problem(s)` : 'Every headline number in README, JUDGE-GUIDE and DEVPOST matches the rebuilt results.');
process.exit(bad ? 1 : 0);
