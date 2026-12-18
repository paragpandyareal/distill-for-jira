# How the Distill tests were done, and how to check them yourself

Everything here can be re-checked from files in this repo. No number in the reports was typed in by hand.

## 1. Where the evidence is
| Path | What it is |
|---|---|
| `evidence/transcripts/main-session.jsonl` | Full log of the orchestrating Claude Code session (Opus). Every tool call and raw result. |
| `evidence/transcripts/subagents/agent-*.jsonl` | Full log of every helper agent (Haiku): data seeding, data export, research, and all 26 race runs. |
| `evidence/transcripts/INDEX.json` | Which file is which (role, model, start and end time). |
| `evidence/tool-results/*.txt` | Large Jira responses that Claude Code saved to disk instead of showing inline (referenced from the transcripts). |
| `evidence/forge-logs/` | Server-side logs from the Forge app (stats per run, errors such as the SIGKILL). |
| `test-data/ledger-*.json` | What each seeding helper SAID it created. Not trusted as truth (one false claim found, KAN-77). |
| `test-data/answer-key.json` | The correct answers, computed by script from raw Jira data. |
| `test-data/race-results.json` | Per-run measurements and pass/fail, computed by script from the race transcripts. |
| `distill-spike/tests/regression.mjs` | Local regression suite (sandbox, SDK, privacy). The current count is printed by CI on every push (`.github/workflows/ci.yml`). |
| `TEST-PLAN.md`, `TEST-RESULTS.md`, `JOURNAL.md` | Plan (written before results), results, and the full story of problems and fixes. |

Transcript format: one JSON object per line, as written by Claude Code. Assistant turns carry `message.model` and
`message.usage` (input, cache write, cache read and output tokens, as reported by the Anthropic API).
Tool calls are `tool_use` blocks, raw tool output is in `tool_result` blocks.

## 2. Test data
Jira Cloud site site-a-xxxxx.atlassian.net, project KAN (team-managed Kanban), 169 issues on 26 Nov 2026:
KAN-1..15 made by hand through the Atlassian MCP, ~150 made by 3 Haiku helpers (labels team-payments,
team-mobile, team-platform), KAN-166..169 stress tickets (long transcript, two prompt-injection canaries, fake PII).

## 3. Answer key (ground truth)
1. Two Haiku helpers pulled every KAN issue through Atlassian's own Rovo MCP `searchJiraIssuesUsingJql` with fields
   summary, issuetype, status, priority, assignee, labels, duedate, parent, description, comment, issuelinks
   (see INDEX.json, role "export", the 09:11 UTC pair).
2. `node test-data/build-answer-key.js <export A jsonl> <export B jsonl>` reads the raw tool results straight out
   of those transcripts (and the saved tool-results files they point to) and computes every answer.
   It only accepts records that include the comment field and warns if any KAN-1..169 is missing.
3. Spot check done by hand: KAN-85 comments read directly with listJiraIssueComments (2 comments, matches).

## 4. The race
- 13 tasks (`test-data/race-tasks.md`), each run by 2 fresh Haiku agents: one allowed only Rovo MCP tools
  (`mcp__claude_ai_Atlassian_MCP__*`), one allowed only Distill tools (`mcp__distill-spike__*`).
- Agents had not seen the data, the answer key or each other. Same wording on both sides. The Rovo side was
  given the cloudId (saves it a lookup call, slightly favours Rovo).
- Each agent ended with `ANSWER: <json>`.
- `node test-data/score-race.js <subagents dir>` reads every race transcript and reports per run:
  correct (vs answer key), total tokens (input + cache write + cache read + output, summed over turns),
  uncached input, output tokens, turns, tool calls, characters of tool output, email addresses seen in tool
  output, wall time (first to last timestamp), and any tool used outside the allowed set ("offSide").

## 5. Re-running everything
```
cd test-data
node build-answer-key.js ../evidence/transcripts/subagents/agent-acec110d64296eb05.jsonl ../evidence/transcripts/subagents/agent-a61a5ecd76fecf9cd.jsonl
node score-race.js ../evidence/transcripts/subagents
cd ../distill-spike && npm install && node tests/regression.mjs
```
The answer-key builder looks for saved tool-result files at their original path and falls back to the copies in
`evidence/tool-results/`, so it works on any machine.

One command does all three and checks the result: `node test-data/verify.js`. It rebuilds the answer key, the race
results and RACE-REPORT.md from the raw transcripts and fails if anything differs from the committed files (the
answer key's `builtAt` time is the only field ignored). GitHub Actions runs it, and the regression suite in fast mode,
on every push.

Redacted evidence: `node test-data/redact-evidence.js evidence <out>` makes a copy with personal and site identifiers
replaced by same-length placeholders. `EVIDENCE_DIR=<out> node test-data/verify.js` must still say MATCH for every
file. CI does exactly this with the copy stored in the private release `evidence-2026-11-27`.

## 6. Known limits of the method (stated honestly)
- Token totals include the agent's own system prompt, re-read from cache every turn. That is real cost, but it
  means a task that needs one extra turn costs ~45k extra tokens regardless of the tool. Uncached input is reported too.
- One run per task per side per round, two rounds (to save cost). Two samples are not a statistical result.
- Only one real Jira user exists, so assignee-based tasks are thin.
- Round 1 (v2.2): Distill called Jira as the app (asApp) because asUser failed. Round 2 (v2.5): Distill calls as the
  user, no fallback (fixed in v2.4). Rovo MCP calls as the user. Both saw the same data in this project.
- Total tokens include the fixed per-turn base. RACE-REPORT.md also shows tokens with that base removed ("added").
- Rovo credit consumption could not be measured.
