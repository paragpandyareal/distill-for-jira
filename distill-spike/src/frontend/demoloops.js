// A2 "Demo data": the page's two loops, kept apart from the JSX so the regression tests can drive them against the
// real seeder (review 3 of A2). `invoke(name, payload)` is @forge/bridge's invoke on the page, a fake in the tests.

// Add (or continue adding): one call, then more steps while each one makes progress. A refusal (no permission, busy,
// a batch already there) is returned as is and never shown as the batch state. Stops after two steps with no progress.
export async function addLoop(invoke, hasBatch, project, onState = () => {}) {
  let s = await invoke(hasBatch ? 'demoMore' : 'demoStart', { project });
  if (s.ok) onState(s);
  let stuck = 0;
  while (s.ok && s.batch && !s.batch.finished && stuck < 2) {
    const before = s.batch.work;
    s = await invoke('demoMore');
    if (!s.ok) break;
    onState(s);
    stuck = s.batch && s.batch.work === before ? stuck + 1 : 0;
  }
  return s;
}

// Remove the tickets the person saw (or forget an empty batch). Repeats while tickets they saw are still waiting and
// each pass deletes something; a ticket that failed is not sent again (its reason is already in `failed`).
export async function removeLoop(invoke, seenIds) {
  let ids = [...seenIds];
  let r = ids.length ? await invoke('demoRemove', { ids }) : await invoke('demoForget');
  let total = r.deleted || 0;
  const failed = [...(r.failed || [])];
  while (r.ok && !r.gone && r.pending > 0 && r.deleted > 0) {
    const no = new Set(failed.map((f) => f.id)); ids = ids.filter((x) => !no.has(x));
    r = await invoke('demoRemove', { ids }); total += r.deleted || 0; failed.push(...(r.failed || []));
  }
  return { r, total, failed, forgot: !seenIds.length };
}
