# Code Mode weaknesses: is Distill better, same, worse, or untested?

Added 27 Nov 2026 at Parag's request. The weaknesses are from a list Parag pasted (sources he cited: Claude Code docs,
Cloudflare blog and developers.cloudflare.com, Anthropic, LeanIX). Each row must end with evidence from a test or a
script reading saved logs. **Everything below is a first read, not yet proven, unless the Evidence column says so.**

| # | Weakness (other Code Mode systems) | Distill, first read | Status | Evidence / how to prove |
|---|---|---|---|---|
| C1 | Claude Code Mode is experimental, may change | Same: Forge `rovo:mcp` module is "Preview" | untested | Quote Forge docs page |
| C2 | Only runs in a few clients (not -p, Agent SDK, Desktop, cloud...) | **Works** in print mode (an ordinary MCP tool); not compared with other Code Mode systems there | partly proven | Every RETEST5, RETEST6 and RETEST7 racer ran in `claude -p` print mode (`test-data/run-retest5.js`; run logs `test-data/retest5-runlog.json` etc.; scores in RETEST5-REPORT.md). Agent SDK and a Rovo agent (#4) still untested |
| C3 | Blocked for enterprise setups (gateway, Bedrock, HIPAA, ZDR) | Probably better: model-independent | untested | Show it works with a different model/client; make no HIPAA claim |
| C4 | Safety review cannot see run-time values | **Better (7 Dec)**: the person approves the concrete changes a run produced (Approvals tab shows the exact comment, status and assignee before -> after), and every run leaves a receipt with the exact script | built, tested | Done (v4 approvals, receipts) |
| C5 | 10-minute time cap | **Worse**: 20 s per program (connection dropped at ~25-28 s) | known | Benchmark v3 at ~1,500 tickets shows whether it bites |
| C6 | Hooks get fussier | Same as any MCP tool | note only | |
| F1 | Tied to Cloudflare Workers | Same kind of lock-in (Atlassian Forge), but data never leaves Atlassian | note | |
| F2 | Gated early, pricing unclear | Same: Preview module; Forge pricing is published | note | Quote Forge pricing page |
| F3 | Sandbox cannot reach the internet | Same, on purpose | proven | Regression tests "no fetch/require/process" |
| F4 | Whole generated API in the agent's context | **Better than Rovo** on tool-list size: one small tool description + optional docs tool. Not compared with other Code Mode systems | measured (2 runs per side) | Always-loaded, in a conversation that never touches Jira: Distill adds 1,507 tokens, Rovo with all its tools adds 29,146 (fields `distillExtra` and `rovoExtra` in `test-data/always-load-cost.json`); Rovo with its write tools off, as in the RETEST7 race, is about 14,000 lighter (`rovoWriteToolsOff` in the same file) |
| F5 | No reliable undo; approval pauses only in some runtimes | **Better**: every write waits for approval in all clients (it happens on the Distill page, not in the AI tool); changes are applied one by one and the result says exactly which worked ("2 of 3 applied"); no undo | built, tested | Done (A1); undo not planned |
| F6 | Tight limits (60 s, ~6,000 tokens output) | **Worse** on time (20 s) and output (8,000-20,000 characters) | known | Regression Q4-Q7, I12; benchmark v3 |
| F7 | Inputs not validated against schemas | Better: fields, keys, JQL bounds and paths are checked | proven | Regression A7, D4, P5-P13 |
| S1 | Needs isolation, limits, monitoring | Isolation and limits proven; monitoring comes with the #5 dashboard | partly | Soak test (94/94), regression suite |
| S2 | Harder to debug generated code | Errors name the failing call and line; #1 receipts will store each script | partly | Regression "error names the failing call", "line number" tests |
| S3 | Depends on the model writing correct code | Measured from 251 race runs a side (FIRST-TRY-REPORT.md): no Distill script failed with a syntax or runtime error; every Distill failure was its own 100-request cap on one question (T10), and those runs used 2.4 scripts against 1.2 across all Distill runs. Rovo's first call failed about as often (bad JQL, wrong tool input). All failing runs recovered. Haiku, 13 questions only | measured | `node test-data/score-first-try.js` (in verify.js) |

Next cheap steps (from HANDOFF.md): C2 with the Agent SDK. (S3 measured 28 Nov evening.) (F4 and C2 print mode done 27 to 28 Nov.)

# Code Mode STRENGTHS: does Distill match them? (added 29 Nov 2026)

> **EXPLORATION ONLY (Parag, 29 Nov ~13:48): the "how to improve" ideas below are not approved to build.**

Parag (29 Nov ~13:41): judges will compare Distill with Code Mode, so list the pros as well as the cons, say where
Distill is better, the same or worse, and for every "worse" find a way to improve it. Source for most rows: a Better
Stack video test of Claude Code's experimental code mode (3 runs on and off, numbers from Claude Code's own logs;
notes in CODE-MODE-VIDEO-NOTES.md). Same rule as above: a row is only "proven" with evidence from a test or a script.

| # | Code Mode strength | Distill | Status | Evidence / how to prove, and how to improve where worse |
|---|---|---|---|---|
| P1 | Fewer trips back to the model (video: about 28% fewer) | Same idea: one script, one result | measured | RETEST9: fewer tokens on 6 questions, level on 7; savings mostly one fewer step (red team K31). Report round trips per question on the page |
| P2 | Faster (video: faster in every run) | Untested: Forge cold start and gateway add time | untested | Plan item 7: server time vs wall time, both tools. If worse: warm-up, smaller bundle |
| P3 | Very consistent across runs (video: all runs within 10 s) | Untested in the write-up; data already exists | untested | Compute min-max of tokens and time per question from existing transcripts (also answers K05); page refresh, item 15 |
| P4 | Parallel calls inside one program | Same (Promise.all), now limited to 20 at once and 500 requests per run | measured | Regression S01c (99 parallel calls), bench extra parallel scripts (bundle 1) |
| P5 | Keeps data in variables between programs (load once, ask many questions) | **Worse**: every run starts empty and fetches again, counting against 20 s / 300 calls | known | DECIDE (Parag): short-lived cache inside Atlassian (0 AI tokens; needs a storage scope = admin re-approval, R28; data kept longer). Fits plan item 9 and Recipes |
| P6 | Every change visible and tracked (real diffs, file history) | **Worse today**: nobody can see afterwards which script produced an answer (Forge logs keep stats only) | known | Plan item 10 (#1 Receipts: answer + exact script + inputs, re-runnable) |
| P7 | Big data on the local machine (44 MB log; 10-minute cap) | **Worse**: 20 s, 64 MB, 300 calls (was 100 until 6 Dec), 500 Jira requests per run | known | Plan item 9 (bulk calls, continuation past 20 s, "split this" hint); benchmark v3 at ~1,500 tickets shows where it bites |
| P8 | Goes through the host's own tools, so permission rules and hooks still check every action | **Same or better**: every call is checked at run time inside Atlassian (allow-list, call and request caps, field checks, email hiding, trap marking), and Jira's own permissions apply as the user | measured | Regression suite (149 tests, incl. bundles 1-5), PERM-REPORT.md (second user saw nothing from SEC) |
| P9 | Can make changes (edits) | **Same, safer (5 Dec)**: comments, assignee changes and status moves, only after the person approves them; no other edits | built, tested | Done (A1 approved writes) |
| P10 | Quality the same as without it | Same: both tools 42/42 correct in RETEST9 | measured | RETEST9-REPORT.md |
| P11 | (A Code Mode con) cost the same as without it | **Better**: fewer tokens on 6 of 13 questions, level on 7, none more | measured | RETEST9-REPORT.md; keep wording to the measured result (K01, K31) |

New weakness rows from the same video (add to the table above when next edited):
- **C4 detail:** auto mode's safety check reads the program once and never sees run-time actions. Distill's answer
  is P8 (per-call checks at run time). Say this in the write-up.
- **C2 detail:** Claude Code's code mode also stops when OpenTelemetry export is on, and needs a subscription or
  console account. Distill is a plain MCP tool (works in `claude -p`; Agent SDK still to test, plan item 7).
- **F5 detail:** a code-mode script crashed half-way and could not simply be undone. Distill reads: a timeout or a
  Jira error mid-run loses all work (R06 in bundle 12; R12 partial results is bundle 13, "Later").
