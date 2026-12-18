import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { runFromPage, listReceipts, rerun } from './pagerun.js';
import { forgeStore } from './receipts.js';
import { SAMPLES, questionTitle } from './samples.js';

const FIRST_TITLE = SAMPLES.find((s) => s.id === 'stale').title;
import { approve, reject, listPending } from './apply.js';
import { chatOn, setChat } from './chatsetting.js';
import { demoState, demoStart, demoMore, demoPreview, demoRemove, demoForget } from './seed.js';
import { listProjects, startProject } from './start.js';

const resolver = new Resolver();
const asUser = (p, o) => api.asUser().requestJira(p, o);

// Called when a user opens the Distill page in Jira. Reading Jira as the user here is what
// triggers Forge's "Allow access" consent, which asUser() from outside AI clients depends on.
resolver.define('whoami', async () => {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return { ok: false, error: `Jira said ${res.status}` };
  const me = await res.json();
  return { ok: true, displayName: me.displayName, accountType: me.accountType };
});

// "Try it" tab. The projects the person can see (as them), for the project picker. B10 (7 Dec): up to 500 (five pages
// of 100) instead of 50; the picker can be typed into to find one.
resolver.define('projects', async () => listProjects(asUser));

// B0 (7 Dec) first screen: the project of the work item the person can see that was updated most recently, so the
// page can show a real answer on open. null when they can see no work item at all (an empty site).
resolver.define('start', async () => startProject(asUser));

resolver.define('samples', async () => SAMPLES.map(({ id, title, code }) => ({ id, title, code })));

// The account id is always Forge's own (req.context), never something the page sends.
// B0: the answer shown when the page opens leaves no receipt (review 2: one per page open crowded out the person's
// own questions). Only the ready-made first question can run this way; anything else is an ordinary run.
resolver.define('run', async ({ payload, context }) => {
  const auto = payload?.auto === true && questionTitle(payload?.code) === FIRST_TITLE;
  return runFromPage(payload?.code, undefined, { accountId: context?.accountId, source: auto ? 'start' : 'page', store: auto ? null : await forgeStore() });
});
resolver.define('receipts', async ({ payload, context }) => listReceipts(await forgeStore(), context?.accountId, payload?.limit));
resolver.define('rerun', async ({ payload, context }) => rerun(await forgeStore(), context?.accountId, payload?.id));

// v3.3 "Changes to approve" and A2 "Demo data": the only places Distill writes to Jira (apply.js, seed.js), always as
// the person pressing the button.
resolver.define('proposals', async ({ context }) => listPending(await forgeStore(), context?.accountId, asUser));
resolver.define('approve', async ({ payload, context }) => approve(await forgeStore(), context?.accountId, payload?.ids, asUser, payload?.seen));
resolver.define('reject', async ({ payload, context }) => reject(await forgeStore(), context?.accountId, payload?.ids));

// The person's own "approve in the AI chat" switch. The page is the only way to turn it on.
resolver.define('chatSetting', async ({ context }) => chatOn(await forgeStore(), context?.accountId));
resolver.define('setChatSetting', async ({ payload, context }) => setChat(await forgeStore(), context?.accountId, payload?.on === true));

// A2 "Demo data": add 60 demo tickets to a project, or remove them. As the person, from the page only (src/seed.js).
resolver.define('demoState', async ({ context }) => demoState(await forgeStore(), context?.accountId));
resolver.define('demoStart', async ({ payload, context }) => demoStart(await forgeStore(), context?.accountId, payload?.project, asUser));
resolver.define('demoMore', async ({ context }) => demoMore(await forgeStore(), context?.accountId, asUser));
resolver.define('demoPreview', async ({ context }) => demoPreview(await forgeStore(), context?.accountId, asUser));
resolver.define('demoRemove', async ({ payload, context }) => demoRemove(await forgeStore(), context?.accountId, payload?.ids, asUser));
resolver.define('demoForget', async ({ context }) => demoForget(await forgeStore(), context?.accountId, asUser));

export const handler = resolver.getDefinitions();
