// Distill: run an agent-written script in a QuickJS sandbox.
// The script can only reach the outside world through host functions we inject (the SDK).
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import variantMod from '@jitl/quickjs-singlefile-cjs-release-sync';
const baseVariant = variantMod.default ?? variantMod;

// QuickJS's own setMemoryLimit is NOT enforced in these WASM builds (tested 26 Nov 2026:
// a 1 MB limit still let a script reach 2 GB and Forge SIGKILLed the function).
// So we give the engine a WebAssembly memory with a hard maximum. It physically cannot grow past it.
const PAGE = 65536;
let modulePromise = null;
let moduleMemoryMb = 0;
let moduleWasmMemory = null; // kept so we can tell a real out-of-memory from other silent failures
function getModule(memoryMb) {
  if (!modulePromise || moduleMemoryMb !== memoryMb) {
    moduleMemoryMb = memoryMb;
    const wasmMemory = new WebAssembly.Memory({ initial: (16 << 20) / PAGE, maximum: (memoryMb << 20) / PAGE });
    moduleWasmMemory = wasmMemory;
    modulePromise = newQuickJSWASMModuleFromVariant(newVariant(baseVariant, { wasmMemory }));
  }
  return modulePromise;
}
// After a crash, out-of-memory or timeout, throw the engine away so the next run starts clean.
function discardModule() { modulePromise = null; moduleWasmMemory = null; }
// WebAssembly memory can grow but never shrink. If a run pushed it past this, start fresh next time.
const GROWN_DISCARD_MB = 48;
const memoryMbUsed = () => (moduleWasmMemory ? moduleWasmMemory.buffer.byteLength / 1048576 : 0);
// An error with no message is only called out-of-memory if the memory really is (nearly) full.
const looksLikeOom = (err, memoryMb) => /out of memory/i.test(err?.message ?? '') || (!err && memoryMbUsed() >= memoryMb - 4);

const WRAP_LINES = 1; // we add one line before the agent's code

// Cut an over-size result down to whole list items that fit in `budget` characters of JSON.
// A list: keep its first items. An object: trim its biggest list and keep every other field.
// Anything else (or an object whose other fields alone are too big): the start of its JSON text.
function keepItems(arr, budget) {
  const kept = []; let used = 2;
  for (const it of arr) {
    const n = (JSON.stringify(it ?? null) ?? 'null').length + (kept.length ? 1 : 0);
    if (used + n > budget) break;
    kept.push(it); used += n;
  }
  return kept;
}
// Never cut between the two halves of an emoji (a lone surrogate is rejected by some clients).
function safeEnd(s, n) { return n > 0 && n < s.length && /[\ud800-\udbff]/.test(s[n - 1]) ? n - 1 : n; }
function fitToCap(value, budget) {
  // The start of the JSON text, sized so that it STILL fits after it is quoted again as a string (quotes and
  // backslashes double when escaped; cold review 27 Nov found a quote-heavy result coming back at twice the cap).
  const asText = () => {
    const s = JSON.stringify(value ?? null) ?? 'null', room = Math.max(0, budget);
    let lo = 0, hi = Math.min(s.length, room);
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (JSON.stringify(s.slice(0, safeEnd(s, mid))).length <= room) lo = mid; else hi = mid - 1; }
    return { partial: s.slice(0, safeEnd(s, lo)), counts: {} };
  };
  if (Array.isArray(value)) {
    const kept = keepItems(value, budget);
    return kept.length ? { partial: kept, counts: { keptItems: kept.length, totalItems: value.length } } : asText();
  }
  if (value && typeof value === 'object') {
    let bigKey = null, bigLen = -1;
    for (const [k, v] of Object.entries(value)) if (Array.isArray(v)) { const n = JSON.stringify(v).length; if (n > bigLen) { bigLen = n; bigKey = k; } }
    if (bigKey === null) return asText();
    const rest = { ...value, [bigKey]: [] };
    const room = budget - JSON.stringify(rest).length;
    if (room <= 2) return asText();
    const kept = keepItems(value[bigKey], room);
    if (!kept.length) return asText();
    return { partial: { ...value, [bigKey]: kept }, counts: { keptItems: kept.length, totalItems: value[bigKey].length, trimmedField: bigKey } };
  }
  return asText();
}

function describeError(err, fallback) {
  if (!err) return fallback;
  const msg = err.message ?? String(err);
  const m = /script\.js:(\d+)(?::(\d+))?/.exec(err.stack ?? '');
  const where = m ? ` (line ${Math.max(1, Number(m[1]) - WRAP_LINES)}${m[2] ? `, col ${m[2]}` : ''})` : '';
  return `${err.name && err.name !== 'Error' ? err.name + ': ' : ''}${msg}${where}`;
}

// v2.21 (red team S37): the engine cannot load a value nested thousands deep (its parser runs out of stack and the
// whole call fails). Host data deeper than MAX_IN_DEPTH is cut there before loading; no real Jira answer comes close
// (a comment's textBody preview is made on the host before this and keeps its words; readTicket reads the cut body,
// so such a comment shows the cut note, which still beats the whole ticket failing as before).
export const MAX_CALLS = 300;      // SDK calls per run (A4); the tool text and SKILL.md say the same number
export const MAX_REQUESTS = 500;   // Jira requests per run, pages and retries included (enforced in index.js)
const MAX_IN_DEPTH = 500;
const CUT_DEEP = '[cut: nested more than 500 levels deep]';
// Stops as soon as it is 500 levels down, so the plain recursion can never overflow the stack (review of bundle 5:
// the first version with its own stack took 121 ms on a 5.6 MB search; this takes about 4 ms).
function depthOver(v, max, d = 0) {
  if (!v || typeof v !== 'object') return false;
  if (d >= max) return true;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (depthOver(v[i], max, d + 1)) return true; return false; }
  for (const k in v) if (depthOver(v[k], max, d + 1)) return true;
  return false;
}
function cutDeep(v, d = 0) {
  if (!v || typeof v !== 'object') return v;
  if (d >= MAX_IN_DEPTH) return CUT_DEEP;
  if (Array.isArray(v)) return v.map((x) => cutDeep(x, d + 1));
  const o = {}; for (const k of Object.keys(v)) o[k] = cutDeep(v[k], d + 1); return o;
}

function shortArgs(args) {
  const s = JSON.stringify(args ?? null);
  return s.length > 160 ? s.slice(0, 157) + '...' : s;
}

/**
 * @param {string} code   agent script body. May use `await` and must `return` a result.
 * @param {Record<string, Record<string, (args:any)=>Promise<any>>>} sdk  e.g. { jira: { search: fn } }
 * @param {{timeoutMs?:number, memoryMb?:number, maxCalls?:number, maxResultChars?:number}} limits
 */
async function runScript(code, sdk, limits = {}) {
  // A4 (6 Dec): 300 SDK calls (was 100; scripts that read comments one ticket at a time hit 100). The host's backstop
  // of 500 Jira requests per run (index.js, pages and retries included) stays; the tool text names the call limit.
  const { timeoutMs = 20000, memoryMb = 64, maxCalls = MAX_CALLS, maxResultChars = 8000 } = limits;
  const limitText = `Time limit reached (${timeoutMs / 1000}s). Do less work per run.`;
  const memText = `Memory limit reached (${memoryMb} MB). Keep less data in variables, ask Jira for fewer fields.`;
  const silentText = 'The sandbox stopped without an error message. Try a smaller script.';
  const QuickJS = await getModule(memoryMb);
  const runtime = QuickJS.newRuntime();
  runtime.setMaxStackSize(1024 * 1024);
  // v2.22 (review 1 of bundle 12): the host passes its own deadline so both clocks end at the same moment.
  const deadline = Number.isFinite(limits.deadlineAt) ? limits.deadlineAt : Date.now() + timeoutMs;
  let timedOut = false;
  runtime.setInterruptHandler(() => { if (Date.now() > deadline) { timedOut = true; return true; } return false; });
  const vm = runtime.newContext();

  const calls = [];
  let callsStarted = 0; // v2.18 (red team S01): counted when a call STARTS, so calls that are never awaited count too
  const pending = new Set();
  let poisoned = false; // engine state is suspect, discard after this run
  let hostFailure = null;
  try {
    // v3.3 (approved writes): one level of nesting, so jira.propose.comment works. The op name is the full path.
    const addFns = (objHandle, prefix, fns) => {
      for (const [name, fn] of Object.entries(fns)) {
        if (fn && typeof fn === 'object') { const sub = vm.newObject(); addFns(sub, `${prefix}.${name}`, fn); vm.setProp(objHandle, name, sub); sub.dispose(); continue; }
        const fnHandle = vm.newFunction(name, (...argHandles) => {
          const args = argHandles.length ? vm.dump(argHandles[0]) : undefined;
          const op = `${prefix}.${name}`;
          const deferred = vm.newPromise();
          if (callsStarted++ >= maxCalls) {
            calls.push({ op, error: 'call limit' });
            const err = vm.newError(`Call limit reached (${maxCalls} calls per run; at most ${MAX_REQUESTS} Jira requests in all). Fetch more per call (maxResults up to 100, or jira.searchAll) or split the job.`);
            deferred.reject(err); err.dispose();
            return deferred.handle;
          }
          const started = Date.now();
          const p = Promise.resolve()
            .then(() => fn(args))
            .then((value) => {
              const json = JSON.stringify(depthOver(value, MAX_IN_DEPTH) ? cutDeep(value) : (value ?? null));
              calls.push({ op, ms: Date.now() - started, bytes: json.length });
              // Refuse responses that could not fit in the sandbox, BEFORE copying them in.
              const maxIn = Math.floor(((memoryMb << 20) - (24 << 20)) / 4);
              if (json.length > maxIn) throw new Error(`response too large for the sandbox (${json.length} chars, max ${maxIn}). Ask for fewer fields or fewer results.`);
              if (!vm.alive) return;
              const h = vm.newString(json);
              const parse = vm.unwrapResult(vm.evalCode('JSON.parse'));
              const res = vm.callFunction(parse, vm.undefined, h);
              h.dispose(); parse.dispose();
              if (res.error) { // usually out of memory while loading a big response
                const e = vm.dump(res.error); res.error.dispose(); poisoned = true;
                const err = vm.newError(`${op}(${shortArgs(args)}) returned too much data for the sandbox (${json.length} chars): ${e?.message ?? e}. Ask for fewer fields or fewer results.`);
                deferred.reject(err); err.dispose();
              } else { deferred.resolve(res.value); res.value.dispose(); }
              deferred.dispose();
            })
            .catch((e) => {
              const msg = String(e?.message ?? e);
              // Emails hidden BEFORE the cut (review of bundles 3+4), so a cut never leaves half an address.
              const shown = limits.hideText ? limits.hideText(msg) : msg;
              calls.push({ op, ms: Date.now() - started, error: shown.slice(0, safeEnd(shown, 200)) });
              if (!vm.alive) return;
              try {
                const err = vm.newError(`${op}(${shortArgs(args)}) failed: ${msg}`);
                deferred.reject(err); err.dispose();
                deferred.dispose();
              } catch (inner) { poisoned = true; hostFailure = `${op} failed and the sandbox could not recover: ${String(inner?.message ?? inner).slice(0, 120)}`; }
            })
            .finally(() => {
              pending.delete(p);
              if (vm.alive && runtime.alive) { try { runtime.executePendingJobs(); } catch { poisoned = true; } }
            });
          pending.add(p);
          return deferred.handle;
        });
        vm.setProp(objHandle, name, fnHandle);
        fnHandle.dispose();
      }
    };
    for (const [ns, fns] of Object.entries(sdk)) {
      const nsHandle = vm.newObject();
      addFns(nsHandle, ns, fns);
      vm.setProp(vm.global, ns, nsHandle);
      nsHandle.dispose();
    }

    if (limits.prelude) {
      const pre = vm.evalCode(limits.prelude, 'prelude.js');
      if (pre.error) { const e = vm.dump(pre.error); pre.error.dispose(); return { ok: false, error: `Prelude failed: ${e?.message ?? e}`, calls }; }
      pre.value.dispose();
    }
    const wrapped = `(async () => {\n${code}\n})()`;
    let result;
    try { result = vm.evalCode(wrapped, 'script.js'); }
    catch (e) { poisoned = true; return { ok: false, error: `Sandbox crashed: ${String(e?.message ?? e)}`, calls }; }
    if (result.error) {
      const err = vm.dump(result.error); result.error.dispose();
      if (timedOut) { poisoned = true; return { ok: false, error: limitText, calls }; }
      if (looksLikeOom(err, memoryMb)) { poisoned = true; return { ok: false, error: memText, calls }; }
      if (!err) { poisoned = true; return { ok: false, error: silentText, calls }; }
      return { ok: false, error: describeError(err, 'Script error'), calls };
    }
    const promiseHandle = result.value;
    const settled = vm.resolvePromise(promiseHandle);
    promiseHandle.dispose();
    runtime.executePendingJobs();

    let to, iv;
    const timer = new Promise((r) => { to = setTimeout(() => r('timeout'), Math.max(0, deadline - Date.now())); });
    const watch = new Promise((r) => { iv = setInterval(() => { if (hostFailure) r('hostFailure'); }, 50); });
    const outcome = await Promise.race([settled, timer, watch]).finally(() => { clearTimeout(to); clearInterval(iv); });
    if (outcome === 'hostFailure') return { ok: false, error: hostFailure, calls };
    if (outcome === 'timeout' || timedOut) { poisoned = true; return { ok: false, error: limitText, calls }; }
    if (outcome.error) {
      const err = vm.dump(outcome.error); outcome.error.dispose();
      if (looksLikeOom(err, memoryMb)) { poisoned = true; return { ok: false, error: memText, calls }; }
      if (!err) { poisoned = true; return { ok: false, error: silentText, calls }; }
      return { ok: false, error: describeError(err, 'Script error'), calls };
    }
    let value = vm.dump(outcome.value); outcome.value.dispose();
    // A script may raise its own result cap with resultLimit(n). The host clamps it again, so writing the
    // global directly cannot go past resultLimitMax.
    let resultCap = maxResultChars;
    if (limits.resultLimitMax) {
      const h = vm.getProp(vm.global, '__distillResultLimit'); const asked = Number(vm.dump(h)); h.dispose();
      // Can only raise the cap, never lower it below the default.
      if (Number.isFinite(asked) && asked > 0) resultCap = Math.max(maxResultChars, Math.min(limits.resultLimitMax, Math.floor(asked)));
    }
    // privacy and trap-text pass BEFORE any truncation, so a cut can never split an email or a marked sentence.
    // Nothing the script does can switch this off.
    if (limits.redact) value = limits.redact(value);
    const text = JSON.stringify(value ?? null) ?? 'null';
    // v2.26 (receipts review): the WHOLE answer's text and shape, for the receipt's fingerprint; never sent to the AI.
    const answer = { text, shape: Array.isArray(value) ? { type: 'list', items: value.length } : value && typeof value === 'object' ? { type: 'object', keys: Object.keys(value).length } : { type: value === null ? 'null' : typeof value } };
    if (text.length > resultCap) {
      // Keep what fits (v2.14): whole list items up to the cap, so the AI can often answer without a second run.
      // Valid JSON always; the cut is made after the privacy and trap-text pass, so nothing unmarked gets through.
      const fit = fitToCap(value, resultCap - 400);
      return {
        ok: true, truncated: true, calls, answer,
        result: { truncated: true, totalChars: text.length, limitChars: resultCap, ...fit.counts,
                  hint: fit.counts.keptItems !== undefined
                    ? `Result too big: kept the first ${fit.counts.keptItems} of ${fit.counts.totalItems} items. If what you need is missing, search for fewer, more specific words, or raise the cap with resultLimit(n) (max ${limits.resultLimitMax || maxResultChars}).`
                    : `Result too big: this is the start of it. Return counts, keys or grep() hits instead of whole issues, or raise the cap with resultLimit(n) (max ${limits.resultLimitMax || maxResultChars}).`,
                  partial: fit.partial },
      };
    }
    return { ok: true, result: value, truncated: false, calls, answer };
  } catch (e) {
    poisoned = true;
    const msg = String(e?.message ?? e);
    // v2.21 (S37): a result nested thousands deep cannot be read out of the engine; say so plainly.
    if (/Maximum call stack/i.test(msg)) return { ok: false, error: 'Result is nested too deeply to send back. Return a flatter result (lists of plain values).', calls };
    return { ok: false, error: `Sandbox error: ${msg}`, calls };
  } finally {
    // v2.18: tell the host the run is over first, so requests still waiting in its queue never start (review of bundle 1).
    if (limits.onEnd) { try { limits.onEnd(); } catch { /* never block cleanup */ } }
    let pt;
    await Promise.race([Promise.allSettled([...pending]), new Promise((r) => { pt = setTimeout(r, 500); })]);
    clearTimeout(pt);
    if (pending.size) poisoned = true; // a host call is still running; never reuse this engine
    try { vm.dispose(); runtime.dispose(); } catch { poisoned = true; }
    if (poisoned || memoryMbUsed() > GROWN_DISCARD_MB) discardModule();
  }
}

export { runScript, discardModule };
