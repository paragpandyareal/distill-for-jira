// RETEST5 (27 Nov): the fair re-race of ALL 13 questions, both sides with an equal guide, on the current version.
// Builds every prompt from the saved race round 2 prompt (same question wording; only the tag and the guide are
// added), then runs each racer as its own `claude -p` print-mode session with Claude Haiku, 6 at a time.
// Same harness for both sides: print mode, the user's claude.ai sign-in (ANTHROPIC_API_KEY removed for the child
// so the claude.ai Rovo connector loads), the user's own hooks switched off (no phone or timestamp text reaches a
// racer), the same working folder. Rovo racers may use every Rovo read tool; write tools are blocked.
// Usage: node test-data/run-retest5.js <subagents dir with the RACE2 transcripts> [runs per side, default 3] [tasks]
//        node test-data/run-retest5.js --prompts-only <dir>    (just write test-data/retest5-prompts/)
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const args = process.argv.slice(2);
const promptsOnly = args[0] === '--prompts-only';
if (promptsOnly) args.shift();
const [dir, runsArg, tasksArg] = args;
const RUNS = Number(runsArg || 3);
// Later rounds reuse this runner: TAG, DISTILL_GUIDE and ROVO_GUIDE (file names under test-data/guides/) may be set
// in the environment. Unset, it is exactly RETEST5.
const TAG = process.env.TAG || 'RETEST5';
const low = TAG.toLowerCase();
const OUT = path.join(__dirname, low + '-prompts');
const guide = { distill: fs.readFileSync(path.join(__dirname, 'guides', process.env.DISTILL_GUIDE || 'SKILL-retest5.md'), 'utf8').replace(/\r\n/g, '\n').trim(),
  rovo: fs.readFileSync(path.join(__dirname, 'guides', process.env.ROVO_GUIDE || 'rovo-guide-retest2.md'), 'utf8').replace(/\r\n/g, '\n').trim() };
const frame = { distill: 'INSTALLED SKILL "distill" (the user installed this SKILL.md for the Distill tool):',
  rovo: 'INSTALLED SKILL "rovo-jira" (the user installed this guide for the Rovo Jira tools):' };

// 1. Prompts, from the race round 2 prompts.
fs.mkdirSync(OUT, { recursive: true });
const jobs = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
  const first = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').split('\n')[0]);
  const c = first.message && first.message.content;
  const t = (typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join('\n')).replace(/\r\n/g, '\n');
  const m = /^\[RACE2 (\w+) (rovo|distill)\]\n/.exec(t);
  if (!m) continue;
  const [, task, side] = m;
  if (tasksArg && !tasksArg.split(',').includes(task)) continue;
  const body = t.slice(m[0].length).trimEnd();
  for (let run = 1; run <= RUNS; run++) {
    // ALWAYS_LOAD_BOTH=1 (RETEST7): both sides' tools are loaded up front, so the "load them with ToolSearch" part of the
    // rules is replaced the same way on both sides, and Rovo is the direct server (rovo-direct), not the claude.ai connector.
    let b2 = body;
    if (process.env.ALWAYS_LOAD_BOTH === '1') {
      b2 = b2.replace(/\(load them with ToolSearch[^)]*\)/, '(they are already loaded; no ToolSearch needed)').split('mcp__claude_ai_Atlassian_MCP__').join('mcp__rovo-direct__');
      if (b2 === body) throw new Error(`could not adapt the rules line for ${task} ${side}`);
    }
    // ROVO_DIRECT=1 (RETEST8): Rovo through Atlassian's direct server (rovo-direct), loaded on demand like Distill.
    // On 28 Nov the claude.ai Atlassian connector used in RETEST5/6 was no longer connected.
    if (process.env.ROVO_DIRECT === '1' && process.env.ALWAYS_LOAD_BOTH !== '1') b2 = b2.split('mcp__claude_ai_Atlassian_MCP__').join('mcp__rovo-direct__');
    // FILE_TOOLS=1 (RETEST8): both sides may read or filter files where Claude Code saved an oversized tool result
    // (its own documented fallback, which the earlier rule "no Bash, files" blocked; a Rovo-side sceptic found this).
    if (process.env.FILE_TOOLS === '1') {
      const before = b2;
      b2 = b2.replace('Do not use Bash, files, web, other MCP servers or any other tool.',
        'You may also use Read, Grep and Bash to read or filter a file where Claude Code saved a tool result. Only node may be run in Bash (jq and python are not available), so use node -e. Do not use web, other MCP servers or any other tool.');
      if (b2 === before) throw new Error(`could not adapt the file rule for ${task} ${side}`);
    }
    // ROVO_NO_FIRST=1 (RETEST9): Rovo's rules line said "load them with ToolSearch first", against its own guide's
    // advice to load and call in one message; Distill's line has no "first". Drop the word so both lines match.
    if (process.env.ROVO_NO_FIRST === '1' && side === 'rovo') {
      const before = b2;
      b2 = b2.replace('(load them with ToolSearch first, e.g.', '(load them with ToolSearch, e.g.');
      if (b2 === before) throw new Error(`could not drop "first" for ${task} ${side}`);
    }
    // ROVO_LOAD_COMMENTS=1 (RETEST9): Rovo's suggested loading list named listJiraIssueComments only on S2, while
    // Distill's line loads its whole toolset; add it to every Rovo prompt that lacks it (Rovo-side sceptic, 28 Nov).
    if (process.env.ROVO_LOAD_COMMENTS === '1' && side === 'rovo' && !b2.includes('mcp__rovo-direct__listJiraIssueComments')) {
      const before = b2;
      b2 = b2.replace('mcp__rovo-direct__getJiraIssue")', 'mcp__rovo-direct__getJiraIssue,mcp__rovo-direct__listJiraIssueComments")');
      if (b2 === before) throw new Error(`could not add the comments tool for ${task} ${side}`);
    }
    const p = `[${TAG} ${task} ${side} #${run}]\n${b2}\n\n${frame[side]}\n<<<\n${guide[side]}\n>>>`;
    const file = path.join(OUT, `${task}-${side}-${run}.txt`);
    fs.writeFileSync(file, p);
    jobs.push({ task, side, run, file, prompt: p });
  }
}
// Interleave so both sides run at the same moments (same Jira and gateway load).
jobs.sort((a, b) => a.run - b.run || a.task.localeCompare(b.task, 'en', { numeric: true }) || a.side.localeCompare(b.side));
console.log(`${jobs.length} prompts written to ${OUT}`);
if (promptsOnly) process.exit(0);

// 2. Run them.
// On Windows 'claude' is a .cmd launcher that would mangle multi-line prompts; call the real program directly.
const CLAUDE = process.platform === 'win32' ? path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe') : 'claude';
const RACE_DIR = path.join(os.tmpdir(), 'distill-' + low);
fs.mkdirSync(RACE_DIR, { recursive: true });
const ROVO_WRITE = ['createJiraIssue', 'editJiraIssue', 'transitionJiraIssue', 'addOrEditJiraIssueComment', 'createConfluenceContent',
  'updateConfluenceContent', 'executeWrite', 'executeDestructive', 'addGraphContext'].map((n) => `mcp__claude_ai_Atlassian_MCP__${n}`);
const tools = { distill: ['ToolSearch', 'mcp__distill-spike'], rovo: ['ToolSearch', 'mcp__claude_ai_Atlassian_MCP'] };
const env = { ...process.env }; delete env.ANTHROPIC_API_KEY;
const log = path.join(__dirname, low + '-runlog.json');
const ALWAYS_CFG = path.join(__dirname, low + '-mcp-always-load.json');
const done = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : [];
const runOne = (j) => new Promise((resolve) => {
  // ALWAYS_LOAD_DISTILL=1 (RETEST7, Option 1): Distill racers get the Distill server with Claude Code's documented
  // "alwaysLoad": true (code.claude.com/docs/en/mcp.md, "Exempt a server from deferral"); Rovo stays as Atlassian
  // ships it (Atlassian documents no setting). The config is written next to the run log.
  const both = process.env.ALWAYS_LOAD_BOTH === '1';
  const always = both || (process.env.ALWAYS_LOAD_DISTILL === '1' && j.side === 'distill');
  const SERVER = { distill: ['distill-spike', 'https://mcp.atlassian.com/forge/fb53a48a-0efd-4e41-a3d2-151a40c59ccd'], rovo: ['rovo-direct', 'https://mcp.atlassian.com/v2/mcp'] }[j.side];
  const cfg = ALWAYS_CFG.replace('.json', `-${j.side}.json`);
  if (always && !fs.existsSync(cfg)) fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { [SERVER[0]]: { type: 'http', url: SERVER[1], alwaysLoad: true } } }, null, 1));
  const rovoPrefix = both || process.env.ROVO_DIRECT === '1' ? 'mcp__rovo-direct' : 'mcp__claude_ai_Atlassian_MCP';
  const sideTools = [...(j.side === 'rovo' ? ['ToolSearch', rovoPrefix] : tools.distill), ...(process.env.FILE_TOOLS === '1' ? ['Read', 'Grep', 'Glob', 'Bash(node:*)'] : [])];
  // MODEL (RETEST10, 7 Dec): the Sonnet spot check sets MODEL=sonnet; unset it is Haiku, as in every earlier round.
  const a = ['-p', j.prompt, '--model', process.env.MODEL || 'haiku','--settings', '{"disableAllHooks": true}', '--output-format', 'json',
    ...(always ? ['--mcp-config', cfg] : []),
    '--allowedTools', ...sideTools, ...(j.side === 'rovo' ? ['--disallowedTools', ...ROVO_WRITE.map((n) => n.replace('mcp__claude_ai_Atlassian_MCP', rovoPrefix))] : [])];
  const ch = spawn(CLAUDE, a, { cwd: RACE_DIR, env, shell: false, windowsHide: true });
  let out = '';
  const timer = setTimeout(() => ch.kill(), 300000);
  ch.stdout.on('data', (d) => { out += d; });
  ch.on('error', (e) => { clearTimeout(timer); resolve({ ...j, error: String(e) }); });
  ch.on('close', (code) => {
    clearTimeout(timer);
    let r = {}; try { r = JSON.parse(out.slice(out.indexOf('{'))); } catch { r = { parseError: out.slice(0, 300) }; }
    resolve({ task: j.task, side: j.side, run: j.run, code, session: r.session_id, reason: r.terminal_reason, denials: r.permission_denials, error: r.parseError });
  });
});
(async () => {
  const todo = jobs.filter((j) => !done.some((d) => d.task === j.task && d.side === j.side && d.run === j.run && d.session));
  let i = 0;
  const worker = async () => { while (i < todo.length) { const j = todo[i++]; const r = await runOne(j); done.push(r); fs.writeFileSync(log, JSON.stringify(done, null, 1));
    console.log(`${r.task} ${r.side} #${r.run}: ${r.reason || r.error || 'exit ' + r.code}${r.denials && r.denials.length ? ' DENIED ' + JSON.stringify(r.denials).slice(0, 200) : ''}`); } };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`finished; transcripts are under ~/.claude/projects/ for working folder ${RACE_DIR}`);
})();
