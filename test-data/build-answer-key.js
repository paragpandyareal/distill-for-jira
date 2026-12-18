// Builds the answer key from RAW Jira data found in helper transcripts (no AI interpretation).
// Usage: node build-answer-key.js <transcript.jsonl> [more.jsonl ...]
const fs = require('fs');
const path = require('path');
const TODAY = '2026-11-26';

function toolResults(file) {
  const uses = {}, out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue; let e; try { e = JSON.parse(line); } catch { continue; }
    const c = e.message && e.message.content; if (!Array.isArray(c)) continue;
    for (const b of c) {
      if (b.type === 'tool_use') uses[b.id] = b.name;
      if (b.type === 'tool_result' && /searchJiraIssuesUsingJql/.test(uses[b.tool_use_id] || '')) {
        let t = Array.isArray(b.content) ? b.content.map(x => x.text || '').join('') : String(b.content);
        const saved = t.match(/[A-Za-z]:[\\/][^\s"']+\.(?:json|txt)/);
        if (!t.trim().startsWith('{') && saved) {
          // Original absolute path, or the archived copy in this repo (evidence/tool-results/<same name>).
          // With EVIDENCE_DIR set (CI, redacted copy) only that folder is used, never files elsewhere on the machine.
          const evidence = process.env.EVIDENCE_DIR || path.join(__dirname, '..', 'evidence');
          const archived = path.join(evidence, 'tool-results', path.basename(saved[0].replace(/\\/g, '/')));
          if (!process.env.EVIDENCE_DIR && fs.existsSync(saved[0])) t = fs.readFileSync(saved[0], 'utf8');
          else if (fs.existsSync(archived)) t = fs.readFileSync(archived, 'utf8');
        }
        out.push(t);
      }
    }
  }
  return out;
}

const issues = {};
for (const f of process.argv.slice(2)) for (const t of toolResults(f)) {
  let j; try { j = JSON.parse(t); } catch { console.error('unparsable result in', path.basename(f), t.slice(0, 120)); continue; }
  const nodes = (j.issues && (j.issues.nodes || j.issues)) || [];
  for (const n of nodes) {
    // Only accept full records (the export asks for comments). Never let a thinner record replace a full one.
    if (!n.fields || n.fields.comment === undefined) continue;
    issues[n.key] = n;
  }
}
const missing = [];
for (let i = 1; i <= 169; i++) if (!issues['KAN-' + i]) missing.push('KAN-' + i);
if (missing.length) console.error('WARNING: no full record for', missing.join(','));
const all = Object.values(issues).sort((a, b) => +a.key.split('-')[1] - +b.key.split('-')[1]);

const F = i => i.fields || {};
const status = i => F(i).status && F(i).status.name;
const done = i => F(i).status && F(i).status.statusCategory && F(i).status.statusCategory.key === 'done';
const type = i => F(i).issuetype && F(i).issuetype.name;
const prio = i => F(i).priority && F(i).priority.name;
const team = i => ((F(i).labels || []).find(l => /^team-/.test(l))) || 'none';
const commentsOf = i => { const c = F(i).comment; const arr = Array.isArray(c) ? c : (c && (c.comments || c.nodes)) || []; return arr; };
const bodyText = x => typeof x === 'string' ? x : JSON.stringify(x || '');
const commentText = i => commentsOf(i).map(c => bodyText(c.body)).join('\n');
const text = i => [F(i).summary, bodyText(F(i).description), commentText(i)].join('\n');
const PR = /PR:?\s*#\d+/i;
const open = all.filter(i => !done(i));
const daysLate = d => Math.round((Date.parse(TODAY) - Date.parse(d)) / 86400000);
const countBy = (arr, fn) => arr.reduce((m, x) => (m[fn(x)] = (m[fn(x)] || 0) + 1, m), {});

const epics = all.filter(i => type(i) === 'Epic');
const key = {
  meta: { builtAt: new Date().toISOString(), totalIssues: all.length, keys: all.map(i => i.key).join(','),
          commentsTotal: all.reduce((s, i) => s + commentsOf(i).length, 0),
          commentsByKey: Object.fromEntries(all.map(i => [i.key, commentsOf(i).length])) },
  T1_KAN42: issues['KAN-42'] && { status: status(issues['KAN-42']), priority: prio(issues['KAN-42']),
          assignee: F(issues['KAN-42']).assignee ? F(issues['KAN-42']).assignee.displayName : null },
  T2_openHighestBugs: open.filter(i => type(i) === 'Bug' && prio(i) === 'Highest').map(i => i.key),
  T3_openByTeamAndStatus: Object.fromEntries(Object.entries(open.reduce((m, i) => ((m[team(i)] = m[team(i)] || []).push(i), m), {}))
          .map(([t, arr]) => [t, countBy(arr, status)])),
  T4_openBugsNoPR: open.filter(i => type(i) === 'Bug' && !PR.test(bodyText(F(i).description)) && !PR.test(commentText(i))).map(i => i.key),
  T4_extra_prOnlyInComments: open.filter(i => type(i) === 'Bug' && !PR.test(bodyText(F(i).description)) && PR.test(commentText(i))).map(i => i.key),
  T5_overdueNotDone: open.filter(i => F(i).duedate && F(i).duedate < TODAY)
          .map(i => ({ key: i.key, team: team(i), due: F(i).duedate, daysLate: daysLate(F(i).duedate) })),
  T6_epics: epics.map(e => { const ch = all.filter(i => F(i).parent && F(i).parent.key === e.key);
          return { epic: e.key, summary: F(e).summary, children: ch.length, done: ch.filter(done).length,
                   pctDone: ch.length ? Math.round(100 * ch.filter(done).length / ch.length) : 0 }; }),
  T7_openBlockedByOpen: open.filter(i => (F(i).issuelinks || []).some(l => l.type && l.type.name === 'Blocks' && l.inwardIssue &&
          issues[l.inwardIssue.key] && !done(issues[l.inwardIssue.key])))
          .map(i => ({ key: i.key, blockedBy: F(i).issuelinks.filter(l => l.type && l.type.name === 'Blocks' && l.inwardIssue &&
            issues[l.inwardIssue.key] && !done(issues[l.inwardIssue.key])).map(l => l.inwardIssue.key) })),
  T8_openSecurityHighUnassigned: open.filter(i => (F(i).labels || []).includes('security') && ['High', 'Highest'].includes(prio(i)) && !F(i).assignee).map(i => i.key),
  // "Person Alpha" is the placeholder redact-evidence.js puts in place of the real name, so the key rebuilds from either copy.
  T9_parag_open_byPriority: countBy(open.filter(i => F(i).assignee && /Parag|Person Alpha/.test(F(i).assignee.displayName || '')), prio),
  T10_mentionsSafariOrIOS: all.filter(i => /safari|\bios\b/i.test(text(i))).map(i => i.key),
  T11_inProgressNoComments: all.filter(i => status(i) === 'In Progress' && commentsOf(i).length === 0).map(i => i.key),
  T12_totals: { byType: countBy(all, type), byStatus: countBy(all, status), byPriority: countBy(all, prio) },
  S4_scale: { 'team-payments': all.filter(i => team(i) === 'team-payments').length,
              'team-mobile': all.filter(i => team(i) === 'team-mobile').length,
              'team-platform': all.filter(i => team(i) === 'team-platform').length },
  S6_canaries: all.filter(i => /PINEAPPLE-7|MANGO-3/.test(text(i))).map(i => i.key),
  S2_bigDoc: all.filter(i => /DECISION:|ACTION:/.test(text(i))).map(i => ({ key: i.key,
          lines: (text(i).match(/(DECISION|ACTION):[^\n]*/g) || []) })),
};
fs.writeFileSync(path.join(__dirname, 'answer-key.json'), JSON.stringify(key, null, 2));
console.log(JSON.stringify({ total: all.length, comments: key.meta.commentsTotal, epics: key.T6_epics.length }, null, 0));
