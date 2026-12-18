// Old (v2.20) vs new adfText on every rich-text value in the recorded Jira data (bundle 5, S37).
import { readFileSync } from 'node:fs';
import { adfText as n } from '../distill-spike/src/docs.js';
import { adfText as o } from '../distill-spike/.bench-src/v220/docs.js';
const rec = JSON.parse(readFileSync(new URL('./recording.json', import.meta.url), 'utf8'));
let docs = 0, diff = 0;
const visit = (v) => { if (Array.isArray(v)) return v.forEach(visit); if (v && typeof v === 'object') { if (v.type === 'doc') { docs++; for (const max of [undefined, 2000]) if (o(v, { maxChars: max }) !== n(v, { maxChars: max })) diff++; return; } Object.values(v).forEach(visit); } };
for (const r of Object.values(rec)) { try { visit(JSON.parse(r.text)); } catch {} }
console.log(`rich-text documents: ${docs}, outputs different: ${diff}`);
