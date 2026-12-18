# Next: beyond Jira, through the same pipe

**Not in this submission.** This page says what comes next and why it fits, so nobody mistakes it for a feature.

The same idea can extend to Confluence ("which specs are out of date?"), Jira Service Management ("which incidents have
no owner?") and Bitbucket ("which pull requests have waited longest?"). Each needs its own read-only permissions,
allow-list, privacy rules and tests. Teamwork Graph, below, is the step that joins them.

## The idea

Today Distill lets an AI ask Jira questions with checks on what goes in and what comes out: the instructions run inside Atlassian, as the person asking,
profile fields are removed first, the AI can only suggest changes, and every run leaves a receipt.

Atlassian's Teamwork Graph links work across products: the spec page, the pull request, the deployment, the team that
owns it. With the graph behind the same pipe, an AI could ask **"why is this work item blocked?"** across spec, code
and deploy, and still see only the answer.

```
  AI instructions ──> Distill sandbox, AS YOU ──> Jira REST (today)
                                              └─> Teamwork Graph queries (next)
                      the aim, same steps for both: allow-list, profile fields removed, emails hidden on the way out,
                      receipts, suggest-only, and the "this came back empty, here is why" warning
```

## Why it fits

- **One graph step instead of many calls.** "Which open bugs have a merged fix but no deploy?" is dozens of REST
  calls today (against the 20 s and 300-call limits); in the graph it is one connected query.
- **The safety story is meant to stay the same.** Graph reads run as the person (`asUser()`), with read-only scopes
  per object type. The aim is to carry every trust property over, but each one needs checking for graph data: for
  example, profile-field removal today knows Jira's shapes, not the graph's.
- **The empty-answer warning matters more.** If the admin has not granted a graph scope (for example
  `read:graph:page:confluence`), the graph can answer "nothing found" with success (as we read the Forge docs on 7 Dec 2026), the graph version of Jira's silent
  "0 issues". Distill already turns Jira's silent zero into a plain warning ("no status named Doen exists here");
  the same check would say "this came back empty: Distill may not be allowed to read Confluence pages here, or you
  cannot see them".

## Why not now (decided 7 Dec, PLAN v3 section 4)

- New scopes would break the 6 Dec permission freeze: a new major version, every admin re-approves, every AI client
  signs in again.
- Judges' sites have no pages, pull requests or deployments linked, so the demo would be empty.
- The first version would be one curated query; the value is in the pipe, which is already built.

## What it would take

1. Add read-only graph scopes for the object types the questions need (work items, pages, pull requests, deployments).
2. Add `graph.query(...)` to the sandbox SDK, behind the same allow-list idea (curated queries only).
3. Extend the empty-answer check to graph results, naming the scope that may be missing.
4. Add ready-made questions such as "why is this blocked?" with the same receipts and inputs as today.
