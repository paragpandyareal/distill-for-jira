// B0 and B10 (7 Dec): the page's project list and its first screen. Both read Jira as the person (request is
// api.asUser().requestJira, or a fake in tests); both are fixed GET/POST reads with no input from the page.
import { route } from '@forge/api';
import { cleanName } from './proposals.js';

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };
const KEY_RE = /^[A-Z][A-Z0-9_]{0,49}$/;

// Up to 500 projects (five pages of 100), sorted by name.
export async function listProjects(request) {
  const projects = [];
  for (let start = 0; start < 500; start += 100) {
    const res = await request(route`/rest/api/3/project/search?maxResults=100&startAt=${start}&orderBy=name`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return start ? { ok: true, projects, more: true } : { ok: false, error: `Jira said ${res.status}` };
    const body = await res.json();
    for (const p of body.values || []) if (KEY_RE.test(p.key)) projects.push({ key: p.key, name: cleanName(p.name ?? p.key) });
    if (body.isLast !== false || !(body.values || []).length) return { ok: true, projects };
  }
  return { ok: true, projects, more: true };
}

// The project of the most recently updated work item the person can see (bounded JQL: the last 10 years), or null.
export async function startProject(request) {
  try {
    const res = await request(route`/rest/api/3/search/jql`, { method: 'POST', headers: JSON_HEADERS,
      body: JSON.stringify({ jql: 'updated >= -3650d ORDER BY updated DESC', fields: ['project'], maxResults: 1 }) });
    if (!res.ok) return { ok: false, error: `Jira said ${res.status}` };
    const body = await res.json();
    const p = body.issues?.[0]?.fields?.project;
    return { ok: true, project: p && KEY_RE.test(p.key) ? { key: p.key, name: cleanName(p.name ?? p.key) } : null };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}
