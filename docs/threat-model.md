# Distill: what it trusts, what it does not, and who can change what

One page for a reviewer. Every line points at the code that enforces it (paths under `distill-spike/src/`).
Known gaps are listed at the end and in [`evidence/LIMITATIONS.md`](evidence/LIMITATIONS.md).

## The picture

```
  Your AI (Claude, Cursor, Rovo)              Atlassian (Forge, your site)
  -------------------------------             ------------------------------------------------
  writes short instructions  ── MCP ──>       Distill runs them in a sandbox, AS YOU
                                              |  reads Jira through an allow-list (GET only)
                                              |  removes profile fields before the instructions see data
                                              |  can only SUGGEST changes (stored, not applied)
  gets a short answer       <── MCP ──        hides email addresses in the answer, saves a receipt
                                              
  You, on the Distill page in Jira:           Approvals: approve -> applied AS YOU; reject -> nothing changes
                                              (optional, off by default: approve in the AI chat, see below)
```

## Trust boundary

| Inside (trusted) | Outside (not trusted) |
|---|---|
| Distill's host code on Forge, Forge storage, Jira's own permission checks | The instructions the AI sends, everything in Jira text (it may contain orders aimed at an AI), the AI itself |

## What the instructions can and cannot do

| Can | Cannot | Enforced in |
|---|---|---|
| Read Jira **as the person asking** | Read as the app: there is no `asApp()` fallback; without the person's consent the run stops | `index.js` (callJira comment), `CONSENT_HELP` |
| Call a fixed list of read (GET) paths: issues, search, projects, fields, statuses, boards, sprints, epics, filters, myself | Call people, group, role, permission, watcher or vote paths, or expand them into an answer | `policy.js` `ALLOWED_PATHS`, `DENIED_SEGMENTS`, `DENIED_PREFIXES`, `DENIED_EXPAND` |
| Suggest a comment, an assignee change or a status move | Write anything to Jira | `sandbox.js` SDK (`jira.propose.*` only stores a suggestion), `proposals.js` |
| Use up to 20 s, 64 MB, 300 SDK calls, 500 Jira requests | Run longer, use more memory, loop forever, reach the network | `sandbox.js` (QuickJS in WebAssembly, `MAX_CALLS`, `MAX_REQUESTS`, shared deadline) |
| Return a short answer (8,000 characters by default, up to 24,000 if the script asks with `resultLimit`) | Return email addresses: any left in the answer or error text are hidden on the way out | `index.js` `redactValue`, `capError` |
| | See profile fields: `emailAddress`, `avatarUrls`, `timeZone`, `locale` are removed from every Jira answer before the instructions get it | `policy.js` `STRIP_KEYS` |

## Who can change Jira

| Change | Who | How it is limited | Enforced in |
|---|---|---|---|
| Comment, assign, move a status | Only the person the suggestion belongs to, by pressing Approve on the Distill page, or in their AI chat if they switched that on | Applied as that person (Jira's permissions apply); the work item is re-checked when approving; refused if Jira changed since the page showed it; suggestions expire after 24 h; at most 100 waiting | `apply.js` (the only writer for suggestions, loaded only by the page's resolver and `chatapprove.js`), `proposals.js` |
| Add or remove practice work items | The person pressing the button on the Practice data tab | Refused unless the person can create AND delete in that project; Remove deletes only the work items this batch recorded creating, still labelled `distill-demo`, still in that project, created by that person | `seed.js` (page only) |
| Anything else | Nobody: the AI, the Rovo agent and every script can only suggest | | |

### Approving in the AI chat (optional, off by default)

| Question | Answer |
|---|---|
| Who can switch it on? | Only the person, on the Distill page (`resolver.js`, `chatsetting.js`). No script, AI tool or Rovo action can. It ends after 30 days, and anything unclear counts as off |
| What can the tool do? | Apply ONE of that person's own waiting suggestions per call, and only if the work item key and the full text of the change sent in match what is stored, so the AI app's question shows the real change. Over 1,000 characters is refused (approve it in Jira) |
| What can Distill NOT promise? | That the AI app really asked. In our own test on 19 Dec 2026, Claude in Auto mode applied a suggestion without showing a question; with the tool set to "Always ask" it asked, and declining wrote nothing. This is why Jira stays the default, and why the switch says so |

## Records

| Record | Holds | Does not hold | Who sees it | Kept |
|---|---|---|---|---|
| Receipt | The exact instructions, when, where from, a SHA-256 fingerprint of the answer, its shape, the run's numbers | Any Jira content (no answer text, no error text) | Only its owner (key = account id from Forge's context, never from input) | 30 days |
| Suggestion | The change, the work item key, the comment text (emails hidden, AI-like orders marked) | | Only its owner | 24 hours |

## Other entry points

- **MCP clients**: an admin must turn Distill's tools on for the site in Atlassian Administration; each person signs
  in with OAuth and gets only their own access.
- **Rovo agent**: its actions run seven fixed ready-made questions with checked inputs (project key, a word); Rovo
  never sends instructions of its own (`agent.js`).
- **Try it page**: runs through exactly the same path as the AI (`pagerun.js`).

## Known gaps (not defences)

- Text in work items that reads like an order to an AI is **marked**, best effort; it is not a defence. The defence is
  that nothing changes without the person's approval.
- Email addresses typed in work item text are visible to the instructions inside the sandbox; they are hidden only in
  what comes out. Phone numbers and other personal text are not detected.
- A person who approves a bad suggestion has made that change; Distill shows exactly what will happen first.
- Large sites need narrower questions (20 s, 300 calls); continuation across runs is not built.
