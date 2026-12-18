// Old vs new email hiding: parity on ordinary text, new catches S30 forms, timing.
import { redactText as n } from '../distill-spike/src/policy.js';
const OLD = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const o = (s) => String(s).replace(OLD, '[email hidden]');
const parts = ['bob', 'a.b+c', 'x_y', '@', '@', '.', '.com', 'corp', 'example', ' ', ' ', '\n', 'mail', '_', '-', '%', 'é', '9', 'co.uk', '@Raj', 'team@kickoff', '<', '>', '(', ')', ','];
let diff = 0, shown = 0;
for (let k = 0; k < 200000; k++) {
  let s = ''; const L = 1 + Math.floor(Math.random() * 12);
  for (let i = 0; i < L; i++) s += parts[Math.floor(Math.random() * parts.length)];
  if (/é|_[^@]*@|_@/.test(s)) continue; // accented letters and underscores before an @ are meant to differ
  if (o(s) !== n(s)) { diff++; if (shown++ < 8) console.log('DIFF', JSON.stringify(s), '| old', JSON.stringify(o(s)), '| new', JSON.stringify(n(s))); }
}
console.log('random ASCII texts differing:', diff);
for (const e of ['jösé@corp.example', 'bob@exämple.com', 'bob＠corp.example', 'bob@corp​.example', 'bob&#64;corp.example', '"bob smith"@corp.example', 'mail ops@example.org now', 'a@b.com9'])
  console.log(JSON.stringify(e), '->', JSON.stringify(n(e)));
for (const len of [60000, 300000, 2000000]) { let t = Date.now(); n('a'.repeat(len)); const t1 = Date.now() - t; t = Date.now(); n('a'.repeat(len) + '@x'); const t2 = Date.now() - t; t = Date.now(); n('a@'.repeat(len / 2)); console.log(`len ${len}: plain ${t1} ms, with @ ${t2} ms, many @ ${Date.now() - t} ms`); }
