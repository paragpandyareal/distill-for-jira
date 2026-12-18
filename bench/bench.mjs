// Token-impact bench for Distill fixes (29 Nov 2026, Parag's rule: measure every fix with and without).
// Every real script the AI wrote in the print-mode race rounds (RETEST5 to RETEST9; main result RETEST9) are run through Distill's code:
//   node bench/bench.mjs extract                 -> bench/scripts.json (scripts + what the AI got in the race)
//   node bench/bench.mjs record                  -> runs them ONCE against the live TEST site, read-only (API token in
//                                                   C:\work\.distill-bench-token: line 1 email, line 2 token),
//                                                   saving every Jira response to bench/recording.json (not in git)
//   node bench/bench.mjs measure <old> <new> [tag] -> replays all scripts against the recording with two copies of
//                                                   the app code (<old>/<new> = git revisions, or "work" for the
//                                                   working tree), compares what the AI would receive, writes
//                                                   bench/out/<tag>.json and prints a summary.
// A request the recording does not have (new code asking for something new) is fetched live and added, read-only.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const B = join(ROOT, 'bench');
const REC = join(B, 'recording.json');
const TDIR = join(ROOT, 'evidence', 'transcripts');
const TRANS_DIRS = readdirSync(TDIR).filter((d) => /^print-mode/.test(d)); // every race round run in print mode (RETEST5 to RETEST9)
const [mode, a1, a2, a3] = process.argv.slice(2);

function extract() {
  const out = [];
  for (const d of TRANS_DIRS) for (const f of readdirSync(join(TDIR, d)).filter((x) => x.endsWith('.jsonl')).sort()) {
    const TRANS = join(TDIR, d);
    const uses = new Map(), results = new Map();
    for (const line of readFileSync(join(TRANS, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      for (const c of [].concat(o?.message?.content || [])) {
        if (c?.type === 'tool_use' && /distill-run/.test(c.name || '')) uses.set(c.id, c.input?.code ?? '');
        if (c?.type === 'tool_result') {
          let t = c.content; if (Array.isArray(t)) t = t.map((x) => x.text ?? '').join('');
          try { const j = JSON.parse(t); if (typeof j?.content === 'string') t = j.content; } catch {}
          results.set(c.tool_use_id, String(t ?? ''));
        }
      }
    }
    let n = 0;
    for (const [id, code] of uses) out.push({ id: `${d.replace('print-mode', 'r')}/${f.slice(0, 8)}#${++n}`, code, raceResponse: results.get(id) ?? null });
  }
  // Hand-written parallel scripts (review of bundle 1: no race script runs Jira calls in parallel), so queue and
  // concurrency changes are measured too.
  if (existsSync(join(B, 'extra-scripts.json'))) out.push(...JSON.parse(readFileSync(join(B, 'extra-scripts.json'), 'utf8')).map((x) => ({ ...x, raceResponse: null })));
  writeFileSync(join(B, 'scripts.json'), JSON.stringify(out, null, 1));
  console.log(`extracted ${out.length} scripts from ${TRANS_DIRS.join(', ')}`);
}

// ---- Jira access: live (read-only token) and recorded ----
let live = null;
async function liveRequest(p, opts = {}) {
  if (!live) {
    const [user, token] = readFileSync('C:/work/.distill-bench-token', 'utf8').split(/\r?\n/).map((s) => s.trim());
    const site = 'https://site-a-xxxxx.atlassian.net';
    const cloudId = (await (await fetch(`${site}/_edge/tenant_info`)).json()).cloudId;
    live = { base: `https://api.atlassian.com/ex/jira/${cloudId}`, auth: 'Basic ' + Buffer.from(`${user}:${token}`).toString('base64') };
  }
  const method = opts.method || 'GET';
  // Read-only guard: GET, or the search POST only.
  if (method !== 'GET' && !(method === 'POST' && /^\/rest\/api\/3\/search\/jql$/.test(p))) throw new Error(`bench refuses ${method} ${p}`);
  const res = await fetch(live.base + p, { method, headers: { ...(opts.headers || {}), Authorization: live.auth }, body: opts.body });
  return { status: res.status, retryAfter: res.headers.get('Retry-After'), text: await res.text() };
}
const key = (p, opts = {}) => `${opts.method || 'GET'} ${p} ${opts.body || ''}`;
let rec = existsSync(REC) ? JSON.parse(readFileSync(REC, 'utf8')) : {};
let added = 0;
const toResponse = (r) => ({ ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: (h) => (/retry-after/i.test(h) ? r.retryAfter : null) },
  json: async () => JSON.parse(r.text), text: async () => r.text });
const recordedJira = async (path, opts = {}) => {
  const p = path?.value ?? String(path), k = key(p, opts);
  if (!(k in rec)) { rec[k] = await liveRequest(p, opts); added++; }
  return toResponse(rec[k]);
};

// ---- app code at a git revision ----
async function loadApp(rev) {
  if (rev === 'work') return import(pathToFileURL(join(ROOT, 'distill-spike', 'src', 'index.js')).href + `?w=${Date.now()}`);
  const dir = join(ROOT, 'distill-spike', '.bench-src', rev.replace(/[^\w.-]/g, '_'));
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  // Every .js file in src at that revision (5 Dec: new modules such as zerocheck.js and receipts.js were missed).
  const files = String(execSync(`git ls-tree --name-only ${rev} distill-spike/src/`, { cwd: ROOT })).split('\n').map((p) => p.trim()).filter((p) => p.endsWith('.js')).map((p) => p.split('/').pop());
  for (const f of files) writeFileSync(join(dir, f), execSync(`git show ${rev}:distill-spike/src/${f}`, { cwd: ROOT }));
  return import(pathToFileURL(join(dir, 'index.js')).href);
}
// What the AI receives, with the run time set to 0 (it changes every run and is not caused by the code).
const normal = (s) => { const j = JSON.parse(s); if (j.stats) j.stats.ms = 0; return JSON.stringify(j); };

async function runAll(app, scripts) {
  const quiet = console.log; console.log = () => {};
  const out = [];
  try { for (const s of scripts) out.push(normal(await app.runDistill({ code: s.code }, recordedJira))); }
  finally { console.log = quiet; }
  return out;
}

async function record() {
  const scripts = JSON.parse(readFileSync(join(B, 'scripts.json'), 'utf8'));
  const app = await loadApp('HEAD');
  const outs = await runAll(app, scripts);
  writeFileSync(REC, JSON.stringify(rec));
  // How close is today's site data to the race day? Compare the result part with what the AI got in the race.
  let same = 0;
  scripts.forEach((s, i) => { try { if (JSON.stringify(JSON.parse(s.raceResponse).result) === JSON.stringify(JSON.parse(outs[i]).result)) same++; } catch {} });
  console.log(`recorded ${Object.keys(rec).length} Jira responses; ${same} of ${scripts.length} scripts give exactly the race-day result today`);
}

async function measure(oldRev, newRev, tag) {
  const scripts = JSON.parse(readFileSync(join(B, 'scripts.json'), 'utf8'));
  const before = await runAll(await loadApp(oldRev), scripts);
  const after = await runAll(await loadApp(newRev), scripts);
  if (added) writeFileSync(REC, JSON.stringify(rec));
  const rows = scripts.map((s, i) => {
    const b = JSON.parse(before[i]), a = JSON.parse(after[i]);
    return { id: s.id, before: before[i].length, after: after[i].length, diff: after[i].length - before[i].length,
      resultSame: JSON.stringify(b.result) === JSON.stringify(a.result) && b.ok === a.ok && b.error === a.error };
  });
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  const changed = rows.filter((r) => r.diff !== 0 || !r.resultSame);
  const report = { tag, oldRev, newRev, scripts: rows.length, totalCharsBefore: sum('before'), totalCharsAfter: sum('after'),
    totalDiff: sum('after') - sum('before'), approxTokensDiff: Math.round((sum('after') - sum('before')) / 4),
    scriptsWithDifferentSize: rows.filter((r) => r.diff !== 0).length, scriptsWithDifferentAnswer: rows.filter((r) => !r.resultSame).length,
    liveRequestsAdded: added, changed };
  mkdirSync(join(B, 'out'), { recursive: true });
  writeFileSync(join(B, 'out', `${tag}.json`), JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ ...report, changed: changed.slice(0, 15) }, null, 1));
}

if (mode === 'extract') extract();
else if (mode === 'record') await record();
else if (mode === 'measure') await measure(a1 || 'HEAD', a2 || 'work', a3 || 'measure');
else console.log('usage: extract | record | measure <oldRev> <newRev|work> [tag]');
