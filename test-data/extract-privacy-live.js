// Pulls the live privacy test (27 Nov 2026) out of the raw Claude Code session log and saves it unchanged.
// Usage: node test-data/extract-privacy-live.js <session.jsonl>
const fs = require('fs');
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const calls = {}; let found = null;
for (const m of lines) for (const b of m.message?.content ?? []) {
  if (b.type === 'tool_use' && /distill-run/.test(b.name) && /blockedPaths/.test(b.input?.code ?? '')) calls[b.id] = { when: m.timestamp, code: b.input.code };
  if (b.type === 'tool_result' && calls[b.tool_use_id]) {
    const raw = Array.isArray(b.content) ? b.content.map((c) => c.text ?? '').join('') : String(b.content);
    found = { ...calls[b.tool_use_id], rawResponse: raw };
  }
}
if (!found) { console.error('live privacy call not found'); process.exit(1); }
let resp = JSON.parse(found.rawResponse); if (resp.content) resp = JSON.parse(resp.content);
fs.writeFileSync('evidence/privacy-2026-11-27/live-run.json', JSON.stringify(found, null, 2));
const r = resp.result, s = resp.stats;
console.log(JSON.stringify({ when: found.when, ok: resp.ok, auth: s.auth.mode, user: r.me.displayName, issues: r.searchAll,
  assigneeEmailsSeen: r.assigneeEmailsSeen, avatarsSeen: r.avatarsSeen, assigneeNamesKept: r.assigneeNamesStillThere,
  myselfHasEmail: r.me.hasEmail, blockedPaths: r.blockedPaths, personalFieldsRemoved: s.privacy.personalFieldsRemoved,
  emailsHiddenInOutput: s.privacy.emailsHiddenInOutput }, null, 1));
