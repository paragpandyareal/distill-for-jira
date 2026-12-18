// Saves a live Distill run, unchanged, from a raw Claude Code session log.
// Picks the LAST distill-run call whose script contains <marker> and that succeeded (ok: true).
// Usage: node test-data/extract-live.js <session.jsonl> <marker> <out.json>
const fs = require('fs');
const [log, marker, outFile] = process.argv.slice(2);
const lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const calls = {}; let found = null;
for (const m of lines) for (const b of m.message?.content ?? []) {
  if (b.type === 'tool_use' && /distill-run/.test(b.name) && (b.input?.code ?? '').includes(marker)) calls[b.id] = { when: m.timestamp, code: b.input.code };
  if (b.type === 'tool_result' && calls[b.tool_use_id]) {
    const raw = Array.isArray(b.content) ? b.content.map((c) => c.text ?? '').join('') : String(b.content);
    let resp = JSON.parse(raw); if (resp.content) resp = JSON.parse(resp.content);
    if (resp.ok) found = { ...calls[b.tool_use_id], rawResponse: raw, parsed: resp };
  }
}
if (!found) { console.error('no successful call with that marker'); process.exit(1); }
fs.writeFileSync(outFile, JSON.stringify(found, null, 2));
console.log(JSON.stringify({ when: found.when, result: found.parsed.result, privacy: found.parsed.stats.privacy, auth: found.parsed.stats.auth.mode }, null, 1));
