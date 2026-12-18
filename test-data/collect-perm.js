// Copies the permission-test transcripts (sessions listed in perm-runlog.json) from each user's Claude Code settings
// folder into evidence/transcripts/perm-test/, so score-perm.js and verify.js read them from the repo.
// Usage: node test-data/collect-perm.js
const fs = require('fs'), path = require('path'), os = require('os');
const root = path.join(__dirname, '..');
const OUT = path.join(root, 'evidence', 'transcripts', 'perm-test');
const HOMES = { user1: path.join(os.homedir(), '.claude'), user2: 'C:\\work\\.claude-distill-user2' };
const log = JSON.parse(fs.readFileSync(path.join(__dirname, 'perm-runlog.json'), 'utf8'));
fs.rmSync(OUT, { recursive: true, force: true }); // no stale smoke-test transcripts (cold review)
fs.mkdirSync(OUT, { recursive: true });
let copied = 0; const missing = [];
for (const r of log.filter((x) => x.session && x.reason === 'completed' && !x.isError)) {
  const projects = path.join(HOMES[r.user], 'projects');
  const hit = !fs.existsSync(projects) ? null : fs.readdirSync(projects).map((d) => path.join(projects, d, r.session + '.jsonl')).find((f) => fs.existsSync(f));
  if (!hit) { missing.push(`${r.task} ${r.side} ${r.user} #${r.run}`); continue; }
  fs.copyFileSync(hit, path.join(OUT, `${r.task}-${r.side}-${r.user}-${r.run}-${r.session}.jsonl`)); copied++;
}
console.log(JSON.stringify({ copied, missing }, null, 1));
process.exit(missing.length ? 1 : 0);
