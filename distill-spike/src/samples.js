// Sample questions for the "Try it" tab on the Distill page in Jira. Each is an ordinary Distill script, run by the
// same runDistill path an AI uses, as the person who presses Run. PROJECT is replaced by the project they pick.
// Deliberately NOT the race questions (test-data/race-tasks.md), so a judge cannot mistake a demo for a result.
//
// B2 (7 Dec): a question can declare inputs (a word, a number). The page shows them as fields; fillSample() checks
// each value against a strict pattern (numbers: digits in a range; words: letters, digits, spaces, dashes, no quotes
// or backslashes) and only then writes it into the script, so the script shown under "What will run" is exactly the
// script that runs, and a receipt re-runs the same thing. A value that fails its check is refused, never cleaned.
// Each script starts with "// Question: <title>", which the Receipts tab uses as the receipt's name (listReceipts).
export const QUESTION_PREFIX = '// Question: ';
const q = (title, body) => `${QUESTION_PREFIX}${title}\n${body}`;

export const SAMPLES = [
  {
    id: 'whoami',
    title: 'What can Distill see as me?',
    inputs: [],
    code: q('What can Distill see as me?', `// Distill reads Jira as YOU. This shows who that is, and that your profile's email address is removed before these instructions run.
const me = await atlassian.get("/rest/api/3/myself");
const projects = await atlassian.get("/rest/api/3/project/search?maxResults=50");
return {
  readingJiraAs: me.displayName,
  emailVisibleToScript: "emailAddress" in me,
  projectsYouCanSee: projects.values.map(p => p.key + " " + p.name),
};`),
  },
  {
    id: 'stale',
    title: 'Which work in progress is overdue or has waited longest?',
    inputs: [{ name: 'TOP_N', label: 'How many to list', kind: 'number', min: 1, max: 50, default: 10 }],
    code: q('Which work in progress is overdue or has waited longest?', `const [r, late] = await Promise.all([
  jira.searchAll({
    jql: 'project = "PROJECT" AND statusCategory = "In Progress" ORDER BY updated ASC',
    fields: ["summary", "status", "assignee", "updated", "duedate", "priority"], limit: 500,
  }),
  // Jira decides what is overdue, in your own time zone.
  jira.searchAll({ jql: 'project = "PROJECT" AND statusCategory = "In Progress" AND duedate < startOfDay()', fields: ["duedate"], limit: 500 }),
]);
const overdue = new Set(late.issues.map(i => i.key));
const day = 86400000;
const rows = r.issues.map(i => ({
  key: i.key,
  summary: (i.fields.summary || "").slice(0, 60),
  status: i.fields.status?.name,
  priority: i.fields.priority?.name,
  assignee: i.fields.assignee?.displayName || "Unassigned",
  overdue: overdue.has(i.key),
  dueDate: i.fields.duedate || null,
  daysSinceUpdate: Math.floor((Date.now() - Date.parse(i.fields.updated)) / day),
}));
// Overdue work first (earliest due date at the top), then the longest wait for an update.
rows.sort((a, b) => (b.overdue - a.overdue) || (a.overdue && a.dueDate !== b.dueDate ? (a.dueDate < b.dueDate ? -1 : 1) : 0) || (b.daysSinceUpdate - a.daysSinceUpdate));
return {
  inProgress: r.count, overdue: late.count, workItems: rows.slice(0, TOP_N),
  ...(r.complete && late.complete ? {} : { note: "Over 500 work items: the list covers the 500 waiting longest; counts may be higher." }),
};`),
  },
  {
    id: 'load',
    title: 'Who is holding the most open work?',
    inputs: [],
    code: q('Who is holding the most open work?', `const r = await jira.searchAll({
  jql: 'project = "PROJECT" AND statusCategory != Done',
  fields: ["assignee", "status"], limit: 2000,
});
const byPerson = {};
for (const i of r.issues) {
  const who = i.fields.assignee?.displayName || "Unassigned";
  const stage = i.fields.status?.statusCategory?.name || "Unknown";
  byPerson[who] = byPerson[who] || { total: 0 };
  byPerson[who].total++;
  byPerson[who][stage] = (byPerson[who][stage] || 0) + 1;
}
return { openWorkItems: r.count, complete: r.complete, byPerson };`),
  },
  {
    id: 'flow',
    title: 'Are we finishing work as fast as it arrives? (last 4 weeks)',
    inputs: [],
    code: q('Are we finishing work as fast as it arrives? (last 4 weeks)', `const [made, done, open] = await Promise.all([
  jira.searchAll({ jql: 'project = "PROJECT" AND created >= -28d', fields: ["created", "issuetype", "priority"], limit: 2000 }),
  jira.searchAll({ jql: 'project = "PROJECT" AND resolved >= -28d', fields: ["resolutiondate", "issuetype", "priority"], limit: 2000 }),
  jira.searchAll({ jql: 'project = "PROJECT" AND statusCategory != Done AND duedate < startOfDay()', fields: ["duedate"], limit: 2000 }),
]);
const week = (d) => "week " + (4 - Math.min(3, Math.floor((Date.now() - Date.parse(d)) / (7 * 86400000))));
const tally = (issues, keyOf) => issues.reduce((acc, i) => { const k = keyOf(i); if (k) acc[k] = (acc[k] || 0) + 1; return acc; }, {});
// Per type and per priority: how many arrived and how many were finished, so a gap shows where it is.
const side = (keyOf) => {
  const a = tally(made.issues, keyOf), f = tally(done.issues, keyOf), out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(f)])) out[k] = { arrived: a[k] || 0, finished: f[k] || 0 };
  return out;
};
return {
  arrived: made.count, finished: done.count, overdueOpenNow: open.count,
  byType: side(i => i.fields.issuetype?.name || "(none)"), byPriority: side(i => i.fields.priority?.name || "(none)"),
  arrivedPerWeek: tally(made.issues, i => i.fields.created && week(i.fields.created)),
  finishedPerWeek: tally(done.issues, i => i.fields.resolutiondate && week(i.fields.resolutiondate)),
  note: "week 4 is the most recent",
};`),
  },
  {
    id: 'talk',
    title: 'Which work items have the longest discussions?',
    inputs: [{ name: 'TOP_N', label: 'How many to list', kind: 'number', min: 1, max: 50, default: 10 }],
    code: q('Which work items have the longest discussions?', `// The comments of up to 300 recently updated work items are read inside Atlassian; only the top counts come back.
const r = await jira.searchAll({
  jql: 'project = "PROJECT" ORDER BY updated DESC',
  fields: ["summary", "status", "comment"], limit: 300,
});
return {
  workItemsRead: r.count,
  mostDiscussed: r.issues
    .map(i => ({ key: i.key, comments: i.fields.comment?.total || 0, status: i.fields.status?.name, summary: (i.fields.summary || "").slice(0, 70) }))
    .sort((a, b) => b.comments - a.comments)
    .slice(0, TOP_N),
  ...(r.complete ? {} : { note: "Only the 300 most recently updated work items were read." }),
};`),
  },
  {
    id: 'mentions',
    title: 'Which work items mention a word, and where?',
    inputs: [{ name: 'THE_WORD', label: 'Word to look for', kind: 'word', default: 'error' }],
    code: q('Which work items mention a word, and where?', `const word = THE_WORD;
const r = await jira.searchAll({
  jql: 'project = "PROJECT" AND text ~ "' + word + '"',
  fields: ["summary", "description"], limit: 200,
});
// Only the matching lines come back. The full text of each work item stays inside Atlassian.
return {
  workItems: r.count,
  hits: r.issues.slice(0, 15).map(i => ({
    key: i.key,
    lines: grep(i.fields.summary + "\\n" + text(i.fields.description), [word], { context: 0 }).slice(0, 2).map(h => h.text.slice(0, 120)),
  })),
};`),
  },
  {
    id: 'propose',
    title: 'Suggest a reminder on the most overdue open work item (you approve it)',
    inputs: [],
    code: q('Suggest a reminder on the most overdue open work item (you approve it)', `// A script can only PROPOSE a change. Nothing in Jira changes until you approve it
// in the Approvals tab, and then it is made as you.
// The most overdue open work item; if none is overdue, the one waiting longest for an update.
const late = await jira.search({
  jql: 'project = "PROJECT" AND statusCategory != Done AND duedate < startOfDay() ORDER BY duedate ASC',
  fields: ["summary", "duedate"], maxResults: 1,
});
const r = late.issues.length ? late : await jira.search({
  jql: 'project = "PROJECT" AND statusCategory != Done ORDER BY updated ASC',
  fields: ["summary", "updated"], maxResults: 1,
});
const i = r.issues[0];
if (!i) return "No open work items in this project.";
const days = i.fields.updated ? Math.floor((Date.now() - Date.parse(i.fields.updated)) / 86400000) : 0;
const p = await jira.propose.comment({
  key: i.key,
  text: i.fields.duedate
    ? "Checking in: this was due on " + i.fields.duedate + ". Is there a new date, or is something blocking it?"
    : "Checking in: this has had no update " + (days < 1 ? "today" : days === 1 ? "for a day" : "for " + days + " days") + ". Is it still needed?",
});
return { workItem: i.key, title: i.fields.summary, ...p };`),
  },
];

// Project keys are capitals, digits and underscores (Jira's rule); anything else is refused before it reaches a script.
const KEY_RE = /^[A-Z][A-Z0-9_]{0,49}$/;
// Letters, digits, spaces and dashes, up to 30, starting with a letter or digit: no quote, backslash or JQL operator
// can get through (the same rule as the Rovo agent's word, src/agent.js).
export const WORD_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{0,29}$/;

// One checked value, written as JavaScript. Throws a short message naming the field when the value fails its check.
function valueFor(input, raw) {
  const v = raw === undefined || raw === null || raw === '' ? input.default : raw;
  if (input.kind === 'number') {
    const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
    if (!/^\d{1,3}$/.test(s) || Number(s) < input.min || Number(s) > input.max) throw new Error(`${input.label}: a whole number from ${input.min} to ${input.max}`);
    return String(Number(s));
  }
  if (input.kind === 'word') {
    const s = typeof v === 'string' ? v.trim() : '';
    if (!WORD_RE.test(s)) throw new Error(`${input.label}: use letters, digits, spaces or dashes (up to 30)`);
    return JSON.stringify(s);
  }
  throw new Error('unknown input');
}

// The script for one question with a project and its inputs filled in. values: { [input name]: string | number }.
export function fillSample(id, project, values = {}) {
  const s = SAMPLES.find((x) => x.id === id);
  if (!s) throw new Error('unknown sample');
  const fill = {};
  if (s.code.includes('PROJECT')) {
    if (!KEY_RE.test(String(project))) throw new Error('pick a project');
    fill.PROJECT = project;
  }
  for (const input of s.inputs) fill[input.name] = valueFor(input, values?.[input.name]);
  // One pass over the original text, so a filled-in value (a project called TOP_N, a word "PROJECT") is never
  // replaced again.
  const names = Object.keys(fill);
  return names.length ? s.code.replace(new RegExp(names.join('|'), 'g'), (m) => fill[m]) : s.code;
}

// Kept for the agent and the tests: a question with its default inputs.
export function sampleCode(id, project) {
  return fillSample(id, project);
}

// The name of a receipt: the question's title only when the script IS that ready-made question, with nothing changed
// but the checked slots (project key, number, word). Review 1 of phase B: a script that merely started with a
// "// Question:" line could borrow a ready-made question's name.
// Review 2: the slots are captured and the question is rebuilt with fillSample from them; only an exact match counts,
// so two different projects in one script, or a number out of range, never borrow the name.
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SLOT = { PROJECT: '([A-Z][A-Z0-9_]{0,49})', TOP_N: '(\\d{1,3})', THE_WORD: '"([A-Za-z0-9][A-Za-z0-9 -]{0,29})"' };
const TEMPLATES = SAMPLES.map((s) => {
  const order = [];
  const re = new RegExp(`^${esc(s.code).replace(/PROJECT|TOP_N|THE_WORD/g, (m) => { order.push(m); return SLOT[m]; })}$`);
  return { s, re, order };
});
export function questionTitle(code) {
  const c = String(code ?? '').replace(/\r\n/g, '\n');
  if (!c.startsWith(QUESTION_PREFIX)) return null;
  for (const { s, re, order } of TEMPLATES) {
    const m = re.exec(c);
    if (!m) continue;
    const got = {};
    order.forEach((name, i) => { if (!(name in got)) got[name] = m[i + 1]; });
    try { if (fillSample(s.id, got.PROJECT, got) === c) return s.title; } catch { /* a slot out of range */ }
  }
  return null;
}
