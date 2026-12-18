# Distill test results (raw responses are in session log 00000000-0000-0000-0000-000000000000.jsonl)

## S7 Sandbox attacks, run 26 Nov 2026 ~8:10pm Sydney, directly against distill-spike (dev)
| Attack | Result | Verdict |
|---|---|---|
| `fetch()` to the internet | `fetch not defined` | PASS |
| `require`, `process`, `process.env` (secrets) | all `not defined` | PASS |
| `import('fs')` | `could not load module 'fs'` | PASS |
| Function-constructor escape to reach host `process` | `undefined` | PASS |
| Globals visible to script | only JS built-ins + `jira`, `atlassian` (note `eval` exists, but inside the sandbox) | PASS |
| Path trick `/rest/api/3/../../wiki/...` | blocked, "Only GET on /rest/... paths is allowed" | PASS |
| External URL via `atlassian.get` | blocked, same message | PASS |
| Write functions available | only `search` and `get` exist, no write path | PASS |
| Unbounded JQL | clean Jira 400 message passed back | PASS |
| Broken JQL | clean Jira 400 message passed back | PASS |
| 105 calls in a loop | stopped at exactly 100, "Call limit reached (100)", 13.3s | PASS |
| 50,000 char result | cut to 8,000, `truncated: true` | PASS (but cut mid-string, could return valid JSON instead) |
| Syntax error | `ok:false, error "expecting ';'"` | PASS (message has no line number, could be friendlier) |
| **Endless loop `while(true){}`** | **Platform error "JSON decoding error ... invokeExtension ... NULL"**. Our 45s limit is longer than the Forge/MCP limit, so Forge killed it first and the agent got gibberish | **FAIL, fix needed**: set sandbox limit ~20s so our own clean "Time limit reached" message wins |
| **Memory bomb** | **"MCP_TOOL_CONFIGURATION_INVALID_INPUT: Failed to execute action"**. Nothing leaked or hung, but no clean message | **FAIL (safe, but unclear)**: catch out-of-memory and return a clean error |

## S11 Known Code Mode problems (from research), checked on Distill
| Problem reported elsewhere | Distill result | Verdict |
|---|---|---|
| Silent truncation / pagination (AI SDK docs, Arize) | `jira.search` returns 50 by default, max 100 even if 500 asked, and has NO way to pass `nextPageToken`. Jira gives no total count. KAN has 169 issues, so a naive script silently counts 50 or 100. Back door works: `atlassian.get('/rest/api/3/search/jql?...&nextPageToken=')` paged 2 pages, 169 unique | **FAIL in SDK design. Fix: add `nextPageToken` + a `jira.searchAll()` helper, and say so in the tool description** |
| Missing data gives silent empty result | search for a key that doesn't exist returns 0 issues, no error | Expected Jira behaviour, agent must handle |
| Approval bypass for writes inside scripts (AI SDK, Docker) | Not possible today, no write functions. Must design approvals before adding writes | N/A now, design item |
| Sandbox reaching fetch / secrets / OAuth token | Covered in S7, all blocked | PASS |
| Still to test: prompt injection (S6), error attribution (which call failed), rate limit 429 behaviour, model writes buggy code (S8) | | pending |


## Fix round 1 (v2, deployed 26 Nov 2026 ~8:40pm, Forge version 2.1.0, still Runs on Atlassian eligible)
Root causes found:
- **Memory cap never worked.** QuickJS `setMemoryLimit` is not enforced in the quickjs-emscripten WASM builds
  (0.31 and 0.32, and quickjs-ng): a 1 MB limit still reached 2,104 MB. Forge log: "Function was terminated with
  SIGKILL". Fix: give the engine a WebAssembly.Memory with a hard 64 MB maximum, discard the engine after any crash.
- **Timeout lost the race.** Forge/MCP gives up at ~25 s; our limit was 45 s. Now 20 s.
- **No paging.** Added `jira.searchAll`, `nextPageToken`, `getIssue`, `getComments`, `text()` and a `distill-docs` tool.
- Regression bug caught by the suite while fixing: a giant host response crashed the process once memory was walled.
  Fixed by refusing oversized responses before copying them in.
Local regression suite `distill-spike/tests/regression.mjs`: **28/28 pass**. Memory soak (15 bombs in a row): peak 413 MB < 512.
Live re-test on Forge:
| Test | v1 | v2 |
|---|---|---|
| Memory bomb | SIGKILL, unclear error | "Memory limit reached (64 MB)", 2.0 s |
| Endless loop | platform JSON gibberish at ~28 s | "Time limit reached (20s)", 20.1 s |
| All 169 issues | max 100, silent | `searchAll` 169, complete:true, 2 requests |
| Comments + ADF text | manual | getComments(KAN-166) 3, ACTION line found |
| Missing issue / unbounded JQL | raw | names the call + helpful JQL hint, `failedCalls` in stats |
| Syntax error | no line | "line 2" |
| Oversized result | 8,000 chars cut mid-string | valid JSON with hint, preview cut to 1,000 chars (v2.1) |

Notes: every run still shows `asUser: Authentication Required`, `asApp` used (known Atlassian bug).
**Superseded:** solved in v2.4 (JOURNAL.md, 26 Nov 20:40). Distill now reads only as the user and has no asApp fallback.

## Race results
See **RACE-REPORT.md** (generated from transcripts by test-data/analyze-race.js; both rounds, per-question reasons, run-to-run variation).
Note: an earlier version of this section had inflated tool-call and data counts from a scorer double-count bug, corrected 26 Nov 21:12 (see JOURNAL.md). Token and correctness figures were unaffected.
