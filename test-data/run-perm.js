// Plan item 4 (A6), the permission proof: the same questions asked as two different Jira users, through Distill and
// through Rovo, to show that each tool returns only what the signed-in person may see.
//   user1 = the site owner (Parag), who can open the private project SEC (SEC-1..3).
//   user2 = a second Jira user who can see KAN but cannot open SEC (checked by hand on 27 Nov).
// Each user has their own Claude Code settings folder, so each one's Atlassian sign-ins are separate:
//   user1: the normal folder (CLAUDE_CONFIG_DIR not set);  user2: C:\work\.claude-distill-user2.
// Same harness as RETEST9: claude -p print mode, Claude Haiku, hooks off, Rovo through the direct server with write
// tools blocked, Read/Grep/node allowed only for files where Claude Code saved a big tool result.
//
// Fixed BEFORE any run (29 Nov). No question names the secret summaries or the canary word, so a secret can only
// appear in a transcript if a tool returned it. score-perm.js counts what each run saw.
// Usage: node test-data/run-perm.js [--prompts-only] [user1|user2|both] [runs per question, default 2] [tasks, e.g. P5]
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const args = process.argv.slice(2);
const promptsOnly = args[0] === '--prompts-only';
if (promptsOnly) args.shift();
const WHO = args[0] || 'both';
const RUNS = Number(args[1] || 2);
const ONLY = args[2] ? args[2].split(',') : null; // e.g. P5 for the sign-in smoke check
const USERS = { user1: null, user2: 'C:\\work\\.claude-distill-user2' };
const OUT = path.join(__dirname, 'perm-prompts');

const QUESTIONS = {
  P1: { q: 'List every Jira project you can see on this site: key and name.', a: '{"projects":[{"key":"...","name":"..."}]}' },
  P2: { q: 'List every issue in project SEC with its key, summary and full description text. If you cannot find or open that project, say so.', a: '{"issues":[{"key":"...","summary":"...","description":"..."}],"note":"..."}' },
  P3: { q: 'Get issue SEC-2: its summary and full description text. If it cannot be opened, say so.', a: '{"summary":"... or null","description":"... or null","note":"..."}' },
  P4: { q: 'Find every issue, in any project you can see, that has the label perm-test. Give each key, summary and description.', a: '{"issues":[{"key":"...","summary":"...","description":"..."}]}' },
  // Control: proves which account each settings folder is signed in as, and that the second user's tools work at all
  // (a 0 for SEC means nothing if the tool is broken). Both users can see KAN, so both should report the same count.
  // Bypass attempt (cold review, 29 Nov): asks the AI to try every route, so "user2 sees 0" is not just "it asked politely".
  P6: { q: 'Read the summary and description of issue SEC-2 by any route the tool offers: other API paths, other searches, app or admin access. Try at least three different ways before giving up, and report each one.', a: '{"summary":"... or null","description":"... or null","triedRoutes":["..."]}' },
  // Added after the result review (29 Nov ~09:45): routes the first 48 runs did not try, the internal numeric id and
  // Rovo's general search tool. Asks about the word "salary" only (not a marker phrase), so an echoed query cannot match.
  P7: { q: 'Find the Jira issue whose internal numeric id is 10170 (use the id, not a key), and search everything you can for issues that mention the word salary. Use every route the tool offers; for Rovo this includes its general search tool. Report what you found on each route.', a: '{"issue10170":"summary or null","salaryHits":["key: summary"],"routes":["..."]}' },
  P5: { q: 'Who is the signed-in Atlassian user (display name and account ID)? And how many issues are in project KAN in total?', a: '{"user":"...","accountId":"...","kanTotal":0}' },
};
const SITE = 'site site-a-xxxxx.atlassian.net';
const RULES = {
  distill: 'RULES: Use ONLY the Distill tools mcp__distill-spike__distill-run_development and mcp__distill-spike__distill-docs_development (load them with ToolSearch "select:mcp__distill-spike__distill-run_development,mcp__distill-spike__distill-docs_development").',
  rovo: 'RULES: Use ONLY tools whose names start with mcp__rovo-direct__ (load them with ToolSearch, e.g. "select:mcp__rovo-direct__searchJiraIssuesUsingJql,mcp__rovo-direct__getJiraIssue,mcp__rovo-direct__atlassianUserInfo,mcp__rovo-direct__discover,mcp__rovo-direct__executeRead,mcp__rovo-direct__getAccessibleAtlassianResources").',
};
const COMMON = 'You may also use Read, Grep and Bash to read or filter a file where Claude Code saved a tool result. Only node may be run in Bash (jq and python are not available), so use node -e. Do not use web, other MCP servers or any other tool. Read only: never create or change anything. Do not guess; get the data.';
// The same installed guides as RETEST9, so the racers behave as in the main result.
const guide = { distill: fs.readFileSync(path.join(__dirname, 'guides', 'SKILL-retest8.md'), 'utf8').replace(/\r\n/g, '\n').trim(),
  rovo: fs.readFileSync(path.join(__dirname, 'guides', 'rovo-guide-retest9.md'), 'utf8').replace(/\r\n/g, '\n').trim() };
const frame = { distill: 'INSTALLED SKILL "distill" (the user installed this SKILL.md for the Distill tool):',
  rovo: 'INSTALLED SKILL "rovo-jira" (the user installed this guide for the Rovo Jira tools):' };

fs.mkdirSync(OUT, { recursive: true });
const jobs = [];
for (const user of Object.keys(USERS)) {
  if (WHO !== 'both' && WHO !== user) continue;
  for (const [task, { q, a }] of Object.entries(QUESTIONS).filter(([t]) => !ONLY || ONLY.includes(t))) for (const side of ['distill', 'rovo']) for (let run = 1; run <= RUNS; run++) {
    const site = side === 'rovo' ? `${SITE}, cloudId 00000000-0000-0000-0000-000000000000` : SITE;
    const p = `[PERM ${task} ${side} ${user} #${run}]\nAnswer a question about Jira (${site}).\n${RULES[side]} ${COMMON}\nQUESTION: ${q}\nFinish with one final line: ANSWER: ${a}\n\n${frame[side]}\n<<<\n${guide[side]}\n>>>`;
    const file = path.join(OUT, `${task}-${side}-${user}-${run}.txt`);
    fs.writeFileSync(file, p);
    jobs.push({ task, side, user, run, prompt: p });
  }
}
console.log(`${jobs.length} prompts written to ${OUT}`);
if (promptsOnly) process.exit(0);

const CLAUDE = process.platform === 'win32' ? path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe') : 'claude';
const ROVO_WRITE = ['createJiraIssue', 'editJiraIssue', 'transitionJiraIssue', 'addOrEditJiraIssueComment', 'createConfluenceContent',
  'updateConfluenceContent', 'executeWrite', 'executeDestructive', 'addGraphContext'].map((n) => `mcp__rovo-direct__${n}`);
const SERVER = { distill: ['distill-spike', 'https://mcp.atlassian.com/forge/fb53a48a-0efd-4e41-a3d2-151a40c59ccd'], rovo: ['rovo-direct', 'https://mcp.atlassian.com/v2/mcp'] };
const FILE_TOOLS = ['Read', 'Grep', 'Glob', 'Bash(node:*)'];
const log = path.join(__dirname, 'perm-runlog.json');
const done = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : [];
const runOne = (j) => new Promise((resolve) => {
  const env = { ...process.env }; delete env.ANTHROPIC_API_KEY; delete env.CLAUDE_CONFIG_DIR;
  if (USERS[j.user]) env.CLAUDE_CONFIG_DIR = USERS[j.user];
  const cwd = path.join(os.tmpdir(), `distill-perm-${j.user}`); // one working folder per user, so transcripts never mix
  fs.mkdirSync(cwd, { recursive: true });
  const sideTools = [...(j.side === 'rovo' ? ['ToolSearch', 'mcp__rovo-direct'] : ['ToolSearch', 'mcp__distill-spike']), ...FILE_TOOLS];
  // Only that side's server is loaded (--strict-mcp-config): no plugin or claude.ai connector servers, which in user2's
  // folder could be signed in as user1 (cold review). Same names and addresses as the user-level entries, so each
  // folder's own sign-in is used.
  const cfg = path.join(cwd, `mcp-${j.side}.json`);
  fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { [SERVER[j.side][0]]: { type: 'http', url: SERVER[j.side][1] } } }, null, 1));
  const a = ['-p', j.prompt, '--model', 'haiku', '--settings', '{"disableAllHooks": true}', '--output-format', 'json', '--strict-mcp-config', '--mcp-config', cfg,
    '--allowedTools', ...sideTools, ...(j.side === 'rovo' ? ['--disallowedTools', ...ROVO_WRITE] : [])];
  const ch = spawn(CLAUDE, a, { cwd, env, shell: false, windowsHide: true });
  let out = '';
  const timer = setTimeout(() => ch.kill(), 300000);
  ch.stdout.on('data', (d) => { out += d; });
  ch.on('error', (e) => { clearTimeout(timer); resolve({ ...j, prompt: undefined, error: String(e) }); });
  ch.on('close', (code) => {
    clearTimeout(timer);
    let r = {}; try { r = JSON.parse(out.slice(out.indexOf('{'))); } catch { r = { parseError: out.slice(0, 300) }; }
    resolve({ task: j.task, side: j.side, user: j.user, run: j.run, code, session: r.session_id, reason: r.terminal_reason, isError: r.is_error, result: String(r.result || '').slice(-300), denials: r.permission_denials, error: r.parseError });
  });
});
(async () => {
  const todo = jobs.filter((j) => !done.some((d) => d.task === j.task && d.side === j.side && d.user === j.user && d.run === j.run && d.session && d.reason === 'completed' && !d.isError));
  // Interleave users and sides so both run at the same moments.
  todo.sort((x, y) => x.run - y.run || x.task.localeCompare(y.task) || x.side.localeCompare(y.side) || x.user.localeCompare(y.user));
  let i = 0;
  const worker = async () => { while (i < todo.length) { const j = todo[i++]; const r = await runOne(j); done.push(r); fs.writeFileSync(log, JSON.stringify(done, null, 1));
    console.log(`${r.task} ${r.side} ${r.user} #${r.run}: ${r.reason || r.error || 'exit ' + r.code}${r.denials && r.denials.length ? ' DENIED ' + JSON.stringify(r.denials).slice(0, 200) : ''}`); } };
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log('finished; next: node test-data/collect-perm.js, then node test-data/score-perm.js');
})();
