// S37 probe: a comment nested N deep; does getComments / readTicket finish, and how fast? (bundle 5)
import { runDistill } from '../distill-spike/src/index.js';
const resp = (b) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => JSON.parse(JSON.stringify(b)), text: async () => '' });
console.log = ((l) => (...a) => { if (!String(a[0]).startsWith('{"stats"')) l(...a); })(console.log);
for (const depth of [100, 800, 1200, 5000]) {
  let node = { type: 'text', text: 'deep words' };
  for (let i = 0; i < depth; i++) node = { type: i % 2 ? 'bulletList' : 'listItem', content: [node] };
  const jira = async (p) => (String(p?.value ?? p).includes('/comment') ? resp({ total: 2, comments: [{ id: '1', author: { displayName: 'A' }, created: '2026-01-01', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'normal comment' }] }] } }, { id: '2', author: { displayName: 'B' }, created: '2026-01-02', body: { type: 'doc', content: [node] } }] }) : resp({ key: 'KK-1', fields: { summary: 's' } }));
  for (const code of ['return (await jira.getComments({ key: "KK-1" })).map(c => c.textBody)', 'return await readTicket("KK-1")']) {
    const t = Date.now(); const r = JSON.parse(await runDistill({ code }, jira, { timeoutMs: 15000 }));
    console.log(`depth ${depth} ${code.slice(7, 25)}: ok=${r.ok} ${Date.now() - t} ms ${JSON.stringify(r.error ?? r.result).slice(0, 90)}`);
  }
}
