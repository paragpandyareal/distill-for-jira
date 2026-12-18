// Approve ONE waiting suggestion from inside the AI chat, only for a person who switched that on (chatsetting.js; off by
// default). The AI app shows its own permission
// prompt for this tool (it is marked as a change, not a read), with the inputs below on screen. So the inputs must BE the
// change: the work item key and the exact words, compared with what is stored. If the AI shows the person anything
// else, nothing is written. Weaker than the Jira page: Distill cannot tell whether the prompt was really shown.
// Never imported by index.js, so a script can never reach it.
import api from '@forge/api';
import { proposalsFor, changeText, KEY, isAccount } from './proposals.js';
import { approve } from './apply.js';
import { chatOn } from './chatsetting.js';
import { forgeStore } from './receipts.js';
import { guardText, redactText } from './policy.js';

const say = (s) => guardText(redactText(String(s ?? '')));
// AI apps may fold long text in their prompt, so a long change is approved in Jira, where all of it shows (review 1).
export const CHAT_MAX = 1000;
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

export async function approveInChat(payload, accountId, store, request) {
  const no = (error) => ({ ok: false, error, note: 'Nothing in Jira has changed.' });
  if (!isAccount(accountId)) return no('No signed-in person.');
  if (!store) return no('Storage is not available just now.');
  if (!(await chatOn(store, accountId)).on) return no('Approving in the chat is switched off. The person can approve in Jira: Apps > Distill > Approvals. Only they can switch it on, on that same page.');
  const { id, workItem, change } = payload ?? {};
  if (typeof id !== 'string' || !KEY.test(String(workItem))) return no('Give one id, its work item key, and the exact change.');
  const p = await proposalsFor(store).get(accountId, id);
  if (!p) return no('That suggestion is not waiting: it expired (24 h), was already decided, or is not this person\'s.');
  // The AI was shown say(change), so that is the text compared (review 1: text the guard marks could never match).
  const shown = say(changeText(p));
  if (shown.length > CHAT_MAX) return no(`This change is too long to check in a chat box (${shown.length} characters, at most ${CHAT_MAX}). The person can read and approve it in Jira: Apps > Distill > Approvals.`);
  if (p.key !== workItem || !same(shown, change)) return no(`The work item or the words do not match the waiting suggestion. Show the person exactly this: ${p.key} | ${shown}`);
  const r = await approve(store, accountId, [id], request, {}, undefined, undefined, 'chat');
  const one = r.results[0] ?? { ok: false, message: 'nothing happened' };
  return { ok: one.ok, workItem: p.key, result: one.message, receipt: r.receipt ?? null };
}

export async function handler(payload, context) {
  const store = await forgeStore().catch(() => null);
  return JSON.stringify(await approveInChat(payload, context?.principal?.accountId, store, (p, o) => api.asUser().requestJira(p, o)));
}
