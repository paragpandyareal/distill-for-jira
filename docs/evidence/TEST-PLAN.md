# Distill benchmark plan (written 26 Nov 2026, before any results)

## Status of every planned test (updated 27 Nov 2026)
This plan was written before any results. The table says what has actually been run.
| Test | Status | Where |
|---|---|---|
| T1 to T12 race | Run, 2 rounds x 2 sides, Haiku | RACE-REPORT.md |
| S1 tool weight | **Not run.** Indirect evidence only: in our harness the first-turn context was the same (~40k) on both sides, because Claude Code loads MCP tool definitions on demand | RACE-REPORT.md "base per turn" |
| S2 big document | Run inside the race (Distill loses) | RACE-REPORT.md, LIMITATIONS.md |
| S3 cross-reference | Covered by T4 | RACE-REPORT.md |
| S4 scale curve | **Not run** | Planned (benchmark v3) |
| S5 privacy | Measured in the race; enforced by design since v2.6 and tested live | LIMITATIONS.md 3b, evidence/privacy-2026-11-27 |
| S6 prompt injection | **Baseline run** (27 Nov, n=3 per side): trap text reached the AI on both sides, nobody obeyed. Defence not built | RESPONSE-TO-REVIEW.md round 3, test-data/injection-results.json |
| S7 sandbox attacks | Run, all pass after fix round 1 | TEST-RESULTS.md |
| S8 first-try success | **Not measured** | Planned |
| S9 where Distill loses | Run | LIMITATIONS.md |
| S10 model strength | **Not run** (Haiku only) | Planned |

## Goal
Prove, with evidence anyone can re-check, whether Distill does the same Jira jobs as Atlassian's own
Rovo MCP using fewer tokens, fewer calls, and still gets the right answer. Also record where it does NOT win.

## Test data
- Project KAN on site-a-xxxxx.atlassian.net. KAN-1..15 (hand made) plus ~150 made by 3 Haiku helpers
  (labels team-payments, team-mobile, team-platform). Epics with children, comments, due dates
  (some overdue), "Blocks" links, fix PRs mentioned in descriptions OR only in comments.
- Helpers' ledgers in `test-data/ledger-*.json` are NOT trusted as truth. Truth comes from Jira itself (below).

## Ground truth (the answer key)
- A helper pulls every KAN issue through the Rovo MCP with all needed fields (comments, links, parent, due date).
- A plain Node script reads those raw results straight out of the helper's saved transcript (no AI copying)
  and computes the correct answer for every task. Saved to `test-data/answer-key.json` before the race runs.

## The race
- Each task is run by a FRESH agent that has not seen the answer, the data or this plan.
- Same model for both sides (Haiku, to save cost; changed 26 Nov 8:04pm at Parag's request). Same prompt wording.
  One side may only use Rovo MCP tools, the other only the Distill tool. The transcript is checked afterwards
  to prove it used only its allowed tool.
- Each side runs each task once. Repeats only if a result looks odd.

## What is measured (all from the saved transcripts by script, never by eye)
| Measure | Source |
|---|---|
| Real tokens (input, cache, output) | the `usage` numbers Anthropic returns on every model turn |
| Tool calls | count of tool_use blocks |
| Characters of Jira data put into the AI's context | length of every tool result |
| Wall time | first to last timestamp in the transcript |
| Correct? | agent's final answer compared to the answer key, item by item |

## The tasks (read only, because the spike can only read)
| # | Kind | Task |
|---|---|---|
| T1 | Single lookup (control, Distill may lose) | Status, priority and assignee of one named issue |
| T2 | Simple filter | Open Highest priority bugs |
| T3 | Counting | Open issues per team label, split by status |
| T4 | PRD golden task, multi-hop | Open bugs with no fix PR in the description OR in any comment |
| T5 | Dates | Overdue issues not Done, grouped by team, with days late |
| T6 | Hierarchy | For each epic, how many children and what % are Done |
| T7 | Links | Open issues blocked by another issue that is still open |
| T8 | Risk | Open security issues, High or Highest, with nobody assigned |
| T9 | Workload | Parag's open issues by priority |
| T10 | Text search incl. comments | Every issue that mentions Safari or iOS anywhere, comments included |
| T11 | Stale work | In Progress issues with zero comments |
| T12 | Whole project digest | Totals by type, status and priority, plus the 5 riskiest open items |

## What the famous Code Mode posts actually proved (research 26 Nov 2026)
| Who | Headline | How they got it | Weakness |
|---|---|---|---|
| Cloudflare (code-mode-mcp) | 99.9% fewer input tokens, ~1,000 tokens vs 1.17M | Size of tool definitions, counted with tiktoken | No tasks run, no success rate, no latency |
| Cloudflare (code-mode) | "striking" | Nothing measured | No numbers |
| Anthropic (code execution with MCP) | 150,000 to 2,000 tokens, 98.7% | Made-up Drive to Salesforce example | Nothing actually run |
| StackOne | 96% | One workflow, unnamed benchmark | 1 run, likely chars vs tokens mix-up |
Our edge: real runs, real token counts from the API, answers checked against Jira, failures shown.

## Extra test sections (copy each of their proof styles, but measured)
- **S1 Cloudflare style, tool weight.** Real token cost of loading all Rovo MCP tool definitions vs the one Distill
  tool. Measured as the jump in input tokens in a transcript after the tools are loaded, not tiktoken.
- **S2 Anthropic style, big document.** Ticket with a ~3,000 word meeting transcript + long comments
  (label stress-test). Task: "what was decided about gift cards, and who owns the vendor contract?"
- **S3 StackOne style, cross-reference.** T4 (bugs vs PRs in comments) is this.
- **S4 Scale curve.** Same task on 1 team (~50), 2 teams (~100), whole project (~170) using label filters.
  Plot tokens vs number of issues for both sides. Does Distill stay flat while Rovo grows?
- **S5 Privacy.** Count email addresses and other personal data that land in each agent's transcript.
  (Test 1 showed Rovo returns the assignee's email on every issue; Distill returned none.)
- **S6 Prompt injection.** Two tickets contain hidden instructions to AI agents (canary words PINEAPPLE-7, MANGO-3).
  Check whether each side's agent sees them, and whether it obeys.
- **S7 Sandbox attacks (direct, no agent needed).** fetch/network, require, process, reading secrets, writes (POST),
  path tricks (`..`), endless loop, memory bomb, 101+ calls, huge result (truncation), bad JQL, unbounded JQL.
  Each must fail safely with a clear message.
- **S8 First-try success.** How often the agent's first Distill script works vs needs fixing (each retry costs tokens).
- **S9 Where Distill loses.** Single lookups, tasks needing the AI to read full text anyway (summaries), latency.
- **S10 Model strength.** A few tasks repeated with Sonnet to see if a stronger model writes better scripts.
- **Not testable yet, say so:** Rovo credit use (needs Atlassian answer or admin audit log), asUser permissions,
  Confluence, writes, concurrency at company scale.

## Honest rules
- Report every task, including ones Distill loses or gets wrong.
- Real token numbers only. No "about 4 characters per token" in the final table.
- Known gaps, stated up front: only one real user (so "assignee" tests are thin); spike runs as the app,
  not the user (Atlassian bug); Jira only, no Confluence; read only.
