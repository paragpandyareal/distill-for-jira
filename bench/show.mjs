// node bench/show.mjs <old-rev> <id> [<id> ...] -- replays the named bench scripts against the recording (no live
// requests) with the old revision and the working tree, and prints what the AI would receive from each (cut to 900
// characters). For looking at the few scripts a bench run reports as changed.
import { readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const [oldRev, ...ids] = process.argv.slice(2);
const rec = JSON.parse(readFileSync(join(ROOT, 'bench', 'recording.json'), 'utf8'));
const scripts = JSON.parse(readFileSync(join(ROOT, 'bench', 'scripts.json'), 'utf8')).filter((s) => ids.includes(s.id));
const jira = async (path, opts = {}) => {
  const k = `${opts.method || 'GET'} ${path?.value ?? String(path)} ${opts.body || ''}`;
  const r = rec[k] || { status: 404, text: '{"errorMessages":["not in the recording"]}' };
  return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: (h) => (/retry-after/i.test(h) ? r.retryAfter : null) }, json: async () => JSON.parse(r.text), text: async () => r.text };
};
async function load(rev) {
  if (rev === 'work') return import(pathToFileURL(join(ROOT, 'distill-spike', 'src', 'index.js')).href);
  const dir = join(ROOT, 'distill-spike', '.bench-src', `show-${rev.replace(/[^\w.-]/g, '_')}`);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const files = String(execSync(`git ls-tree --name-only ${rev} distill-spike/src/`, { cwd: ROOT })).split('\n').map((p) => p.trim()).filter((p) => p.endsWith('.js')).map((p) => p.split('/').pop());
  for (const f of files) writeFileSync(join(dir, f), execSync(`git show ${rev}:distill-spike/src/${f}`, { cwd: ROOT }));
  return import(pathToFileURL(join(dir, 'index.js')).href);
}
const quiet = console.log;
const [a, b] = [await load(oldRev), await load('work')];
for (const s of scripts) {
  console.log = () => {};
  const before = await a.runDistill({ code: s.code }, jira), after = await b.runDistill({ code: s.code }, jira);
  console.log = quiet;
  const cut = (x) => { const j = JSON.parse(x); return JSON.stringify({ ok: j.ok, error: j.error, result: j.result, calls: j.stats?.sdkCalls, requests: j.stats?.jiraRequests ?? j.stats?.requests }).slice(0, 900); };
  console.log(`\n=== ${s.id}\nOLD: ${cut(before)}\nNEW: ${cut(after)}`);
}
