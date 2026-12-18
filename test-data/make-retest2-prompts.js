// Builds the RETEST2 racer prompts from the saved RETEST1 prompts (same wording), swapping only the tag and the guide.
// Distill racers get the current SKILL.md; Rovo racers get test-data/rovo-guide.md, with the same framing line.
// Usage: node make-retest2-prompts.js <subagents dir> <out dir> [tag, default RETEST2] [tasks, default T1,S2]
// RETEST3 (27 Nov, after v2.14): node make-retest2-prompts.js <dir> <out> RETEST3 S2
const fs = require('fs'), path = require('path');
const [dir, out, TAG = 'RETEST2', TASKS = 'T1,S2'] = process.argv.slice(2);
const wanted = TASKS.split(',');
fs.mkdirSync(out, { recursive: true });
const guide = { distill: fs.readFileSync(path.join(__dirname, '..', 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n').trim(),
  rovo: fs.readFileSync(path.join(__dirname, 'guides', 'rovo-guide-retest2.md'), 'utf8').replace(/\r\n/g, '\n').trim() };
const frame = { distill: 'INSTALLED SKILL "distill" (the user installed this SKILL.md for the Distill tool):',
  rovo: 'INSTALLED SKILL "rovo-jira" (the user installed this guide for the Rovo Jira tools):' };
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
  const first = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').split('\n')[0]);
  const c = first.message && first.message.content;
  const t = typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join('\n');
  const m = /^\[RETEST1 (T1|S2) (rovo|distill) #1\]\n/.exec(t);
  if (!m) continue;
  const [, task, side] = m;
  if (!wanted.includes(task)) continue;
  const body = t.slice(m[0].length).split('\n\nINSTALLED SKILL')[0].trimEnd();
  for (let run = 1; run <= 3; run++) {
    const p = `[${TAG} ${task} ${side} #${run}]\n${body}\n\n${frame[side]}\n<<<\n${guide[side]}\n>>>`;
    fs.writeFileSync(path.join(out, `${task}-${side}-${run}.txt`), p);
  }
  console.log(task, side, 'from', f, 'body chars', body.length);
}
