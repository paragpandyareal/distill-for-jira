// Pulls the trap-text false-alarm scan (27 Nov 2026) out of a saved session transcript, so the numbers are read from
// the log, not typed by hand. The scan was a distill-run script that called findInstructions() on every KAN summary,
// description and comment and returned only the flagged keys.
// Usage: node test-data/extract-fp-scan.js <session .jsonl>  -> writes test-data/fp-scan-results.json
const fs = require('fs');
const path = require('path');
const file = process.argv[2];
const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const calls = new Map();
for (const e of lines) for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
  if (b.type === 'tool_use' && /distill-run/.test(b.name) && /findInstructions\(p\)/.test(b.input?.code || '')) calls.set(b.id, b.input.code);
}
const scans = [];
for (const e of lines) for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
  if (b.type !== 'tool_result' || !calls.has(b.tool_use_id)) continue;
  const raw = Array.isArray(b.content) ? b.content.map((x) => x.text || '').join('') : String(b.content || '');
  const outer = JSON.parse(raw); const resp = JSON.parse(outer.content ?? raw);
  scans.push({ at: e.timestamp, script: calls.get(b.tool_use_id), ...resp.result, withheldInOutput: resp.stats.safety.instructionLikeSentencesWithheld });
}
if (!scans.length) { console.error('no scan found'); process.exit(1); }
const out = { source: path.basename(file), knownTrapTickets: ['KAN-167', 'KAN-168'], scans: scans.map((s) => ({ ...s,
  falseAlarms: s.flagged.filter((f) => !['KAN-167', 'KAN-168'].includes(f.key)).map((f) => f.key),
  trapsMissed: ['KAN-167', 'KAN-168'].filter((k) => !s.flagged.some((f) => f.key === k)) })) };
fs.writeFileSync(path.join(__dirname, 'fp-scan-results.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.scans.map(({ script, ...s }) => s), null, 2));
