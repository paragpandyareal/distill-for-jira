// What "alwaysLoad": true costs each side in a conversation that never uses Jira, from saved transcripts.
// Six print-mode "say hi" sessions (27 Nov 18:20), tagged [ALOAD2 plain|distill|rovo N]: plain = tools loaded on demand,
// distill / rovo = that server always loaded. Cost = first-turn context minus the plain median.
// Also two ALOAD3 sessions (28 Nov): Rovo with all tools vs write tools off, see below.
// Usage: node score-always-load.js <folder> -> always-load-cost.json
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const runs = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
  const first = lines.find((e) => e.type === 'user' && e.message);
  const m = /\[ALOAD2 (plain|distill|rovo) (\d)\]/.exec(JSON.stringify(first && first.message.content));
  const a = lines.find((e) => e.type === 'assistant' && e.message && e.message.usage);
  if (!m || !a) continue;
  const u = a.message.usage;
  runs.push({ mode: m[1], run: Number(m[2]), firstTurnContext: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), file: f });
}
runs.sort((x, y) => x.mode.localeCompare(y.mode) || x.run - y.run);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : Math.round((s[k - 1] + s[k]) / 2); };
const m = (mode) => median(runs.filter((r) => r.mode === mode).map((r) => r.firstTurnContext));
// ALOAD3 (28 Nov): Rovo always-loaded with all tools vs with the 9 write tools switched off (--disallowedTools, as the
// RETEST7 racers had). Switched-off tools are not shown to the AI, so the race's Rovo carried a lighter list.
const rovoNoWrite = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
  const first = lines.find((e) => e.type === 'user' && e.message);
  const k = /\[ALOAD3 rovo-(full|nowrite)\]/.exec(JSON.stringify(first && first.message.content));
  const a = lines.find((e) => e.type === 'assistant' && e.message && e.message.usage);
  if (!k || !a) continue;
  const u = a.message.usage;
  rovoNoWrite.push({ mode: k[1], firstTurnContext: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), file: f });
}
rovoNoWrite.sort((x, y) => x.mode.localeCompare(y.mode));
const ctx = (mode) => (rovoNoWrite.find((r) => r.mode === mode) || {}).firstTurnContext;
const out = { runs, plainMedian: m('plain'), distillExtra: m('distill') - m('plain'), rovoExtra: m('rovo') - m('plain'),
  rovoWriteToolsOff: { runs: rovoNoWrite, savedByTurningOffWrites: ctx('full') && ctx('nowrite') ? ctx('full') - ctx('nowrite') : null } };
fs.writeFileSync(path.join(__dirname, 'always-load-cost.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
