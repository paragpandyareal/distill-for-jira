// Counts the Forge memory soak (27 Nov) from the raw helper transcript: each distill-run call once (by id),
// which bomb it ran, and what came back. Usage: node test-data/score-soak.js <transcript.jsonl>
const fs = require('fs');
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const calls = new Map(), results = new Map();
for (const e of lines) for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
  if (b.type === 'tool_use' && /distill-run/.test(b.name) && !calls.has(b.id)) calls.set(b.id, (/\/\/ soak ([ABCD])/.exec(b.input?.code || '') || [])[1] || '?');
  if (b.type === 'tool_result' && calls.has(b.tool_use_id) && !results.has(b.tool_use_id))
    results.set(b.tool_use_id, Array.isArray(b.content) ? b.content.map((x) => x.text || '').join('') : String(b.content));
}
const out = { distillRunCalls: calls.size, byBomb: {}, memoryLimitReached: 0, otherOutcomes: [] , serverMs: [] };
for (const [id, bomb] of calls) {
  out.byBomb[bomb] = (out.byBomb[bomb] || 0) + 1;
  const r = results.get(id) || '';
  if (/Memory limit reached/.test(r)) out.memoryLimitReached++; else out.otherOutcomes.push(r.slice(0, 160));
  try { let j = JSON.parse(r); if (j.content) j = JSON.parse(j.content); if (j.stats) out.serverMs.push(j.stats.ms); } catch {}
}
const sorted = [...out.serverMs].sort((a, b) => a - b);
out.serverMs = { n: sorted.length, min: sorted[0], median: sorted[Math.floor(sorted.length / 2)], max: sorted[sorted.length - 1] };
const text = JSON.stringify(out, null, 1);
// Optional second argument: also write the summary there (verify.js uses this to check the saved summary).
if (process.argv[3]) fs.writeFileSync(process.argv[3], text + '\n');
console.log(text);
