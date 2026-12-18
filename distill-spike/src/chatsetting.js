// "Approve in the AI chat": a person's own switch, OFF unless they turned it on from the Distill page in the last 30
// days. Only the page's resolver (resolver.js) may call setChat: no script, AI tool or Rovo action can turn it on.
// Anything unclear (no person, storage trouble, an odd or old record) counts as off.
import { isAccount } from './proposals.js';

export const CHAT_DAYS = 30;
const keyOf = (accountId) => `s:chat:${accountId}`;

export async function chatOn(store, accountId, now = Date.now()) {
  if (!store || !isAccount(accountId)) return { on: false };
  try {
    const r = await store.get(keyOf(accountId));
    const until = r?.on === true ? Date.parse(r.at) + CHAT_DAYS * 86400000 : NaN;
    return until > now && Date.parse(r.at) <= now + 60000 ? { on: true, until: new Date(until).toISOString() } : { on: false };
  } catch { return { on: false }; }
}

export async function setChat(store, accountId, on, now = Date.now()) {
  if (!store || !isAccount(accountId)) return { on: false, error: 'No signed-in person.' };
  if (on === true) {
    // A save that fails half-way may still have been written (review 2), so it is taken away again.
    try { await store.set(keyOf(accountId), { on: true, at: new Date(now).toISOString() }, { ttl: { unit: 'DAYS', value: CHAT_DAYS } }); }
    catch (e) { await store.delete(keyOf(accountId)).catch(() => {}); throw e; }
  }
  else await store.delete(keyOf(accountId));
  const r = await chatOn(store, accountId, now);
  // Never "on" while the page says it failed (review 1): if it cannot be read back, it is taken away again.
  if (on === true && !r.on) { await store.delete(keyOf(accountId)).catch(() => {}); return { on: false, error: 'That could not be saved.' }; }
  return r;
}
