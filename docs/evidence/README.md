# About this folder

These are the test method, every race report (including the rounds Distill lost) and the known limits.

Files named `evidence/transcripts/...`, `evidence/tool-results/...` and `agent-*.jsonl` in these reports are the raw run logs.
They are not in this repository because they hold private workspace data. What is included: the scored results and run
lists in `test-data/`, the scorers that made them, and `node test-data/check-claims.js`, which checks the numbers in the
README and the judge guide against those results. Labels such as RETEST9 or PLAN v3 are the names of our own rounds and
plans.
