# Distill

**Let AI ask. You decide.** Distill lets an AI assistant answer questions about your Jira work using your own
permissions. It sends back only the answer, not the work items it read. The AI can suggest changes, but nothing
changes in Jira until you approve it. For software teams who want AI help with Jira, and the admins who have to say
yes to it.

![Distill in Jira: pick a question, press Run, get the answer and see what stayed private](docs/img/demo.gif)

**[Install Distill][install]** · [Guide for judges](JUDGE-GUIDE.md) ·
[Results in one screen](docs/results.md) · [How it works](#how-it-works)

Built for **Codegeist 2026**, Apps for Software Teams. An Atlassian Forge app that is also an **MCP server** (Claude,
Cursor or any MCP client can use it) and a **Rovo agent**.

## The problem

AI assistants need Jira context to help a team ship. Today they get it by pulling whole work items into the chat, one
call after another, to answer one question. That is a lot of reading for the AI, it sends far more of your data than
the question needed, and if the AI can also edit Jira, nobody gets asked first.

## What Distill does

The AI sends a short script instead. Distill runs it inside Atlassian, in a locked sandbox, **as the person asking**,
and only the answer comes back. On one of our test questions ("which open work is blocked?") 1,246 characters
came back to the AI instead of 27,778.

| | |
|---|---|
| **Ask a question, see the answer** <br> Pick a project and a question, press Run. The answer is a table with links to the work items. **Show what will run** shows the exact script, and you can change it. | ![Try it tab](docs/img/try-it.png) |
| **See what stayed private** <br> How much Jira data was read inside Atlassian, how small the answer is, how many profile fields (email address, avatar, time zone, locale) were removed, and "Ran as you, never as the app". | ![What stayed private](docs/img/private.png) |
| **The AI suggests, you decide** <br> A comment, an assignee change or a status move waits on the **Approvals** tab, in the exact words. Approve it and it is made as you. Reject it and nothing changes. | ![Approvals tab](docs/img/approvals.png) |
| **Every question leaves a receipt** <br> The exact script, when it ran, where it came from and a fingerprint of the answer (no Jira content), kept for 30 days. Press **Re-run now** to see whether the answer is still the same. | ![Receipts tab](docs/img/receipts.png) |
| **Mistakes are not reported as zero** <br> Jira answers a misspelled status, or a project you cannot see, with a silent "0". Distill says why the answer may be empty and lists what does exist. | ![Warning instead of zero](docs/img/warning.png) |

## Three promises

1. **Runs as you, never as the app.** Every Jira read uses your own access. There is no fallback to the app's
   account. When a search names a project you cannot see, Distill says the project may not be visible to you instead
   of just answering zero.
2. **Profile fields removed, and the AI can only suggest.** Email address, avatar, time zone and locale are removed
   before the script runs, and any email address typed in work item text is hidden on the way out. Changes wait on the
   **Approvals** tab in Jira until you approve them. (Prefer to stay in your AI chat? You can
   [switch that on](#approving-inside-your-ai-chat-optional). It is off by default.)
3. **Every question you run leaves a receipt** (from Try it, your AI or the Rovo agent) that you can re-run later.
   The one exception is the answer the page shows by itself when it first opens.

Only the answer, with a short note, leaves Atlassian. Distill uses no outside servers and has no AI model of its own to
pay for.

## How to use it

### In Jira (no AI tool needed, about 10 minutes)

1. **Install** Distill with the [install link][install]. You need to be a site admin; a free Atlassian developer site
   works. You should see Distill under **Apps** in Jira.
2. Open **Apps > Distill**. If your site has work items, the first screen already shows a real answer. On an empty
   site, open **Practice data** and press **Add 60 practice work items** (a pretend checkout team; one button removes
   exactly those later).
3. On **Try it**, pick a question, change a field, press **Run**. Open **Show what will run** to see the exact script.
4. Try **Suggest a reminder on the most overdue open work item**, then open **Approvals** to approve or reject it.
5. Open **Receipts** and press **Re-run now**.

The [guide for judges](JUDGE-GUIDE.md) walks through every step and what to look for.

### From your own AI assistant (Claude, Cursor, any MCP client)

1. A site admin turns Distill on for AI tools once: **admin.atlassian.com > Apps > Sites > your site > Connected apps >
   Distill**. The **Connect your AI** tab links there.
2. Each person opens **Apps > Distill** in Jira once (this lets Distill read Jira as them).
3. Add the MCP server and sign in with your Atlassian account:

   ```
   https://mcp.atlassian.com/forge/fb53a48a-0efd-4e41-a3d2-151a40c59ccd
   ```

   Claude Code: `claude mcp add --transport http distill <address>`, then `/mcp`, choose distill, Authenticate.
   On claude.ai: Settings > Connectors > Add custom connector, paste the address.
4. Ask something that needs many work items, for example *"Which work in progress has waited longest for an update in
   project CHK?"* The AI writes one script; Distill returns a small answer and a receipt id.

Give your agent [SKILL.md](SKILL.md) (Apache-2.0) so it knows when and how to use Distill.

### Approving inside your AI chat (optional)

Approving in Jira is the default, because there Distill knows it was you who clicked. If you would rather not leave the
chat, open **Approvals** in Jira and switch on **Also let me approve inside my AI chat**. Then, when you tell your AI to
apply a suggestion, your AI app shows the exact change and you press allow or decline.

Two things to know first:

- Your AI app shows that question, not Distill, and Distill cannot check that it did. In Claude, open your connectors,
  choose Distill, then Permissions, and set **Apply one change to Jira** to **Always ask**. Without that, Claude's Auto
  mode can apply a suggestion without asking you (we saw it happen in our own test).
- Only you can switch it on, only on the Distill page, and it turns itself off after 30 days. Each change is still
  made as you, one at a time, and leaves a receipt marked "approved in the AI chat".

### In Rovo, Atlassian's own AI

Open **Rovo chat**, choose the **Distill** agent and try *"Which projects can I use?"*, *"What work in progress is
overdue in CHK?"* or *"Are we keeping up in CHK?"*. Rovo does not send scripts: each of its seven actions runs a fixed,
checked question through the same engine, with the same privacy steps and receipts.

## How it works

```mermaid
flowchart LR
  AI["Your AI<br/>(Claude, Cursor, any MCP client)"] -- "short script" --> MCP
  ROVO["Rovo"] -- "one of seven<br/>fixed questions" --> MCP
  subgraph Atlassian["Inside Atlassian (Forge)"]
    MCP["Distill<br/>MCP tool / Rovo action"] --> SB["Locked sandbox<br/>QuickJS in WebAssembly"]
    SB -- "allowed Jira reads,<br/>as you" --> JIRA[("Jira")]
    JIRA -- "work items<br/>(profile fields removed)" --> SB
    SB -. "suggested change" .-> AP["Approvals tab"]
    SB --> RC["Receipt"]
  end
  SB -- "only the answer<br/>(emails hidden)" --> AI
  SB -. "answer" .-> ROVO
  YOU(("You")) -- "approve" --> AP
  AP -- "change, made as you" --> JIRA
```

- The script can only read, only through an allow-list of Jira routes, with a time, memory and call limit, and no
  network of its own. The script cannot write: a suggestion is saved for you to approve.
- Every Jira call uses `api.asUser()`. If Distill cannot read as you, it refuses to run.
- More detail: [docs/threat-model.md](docs/threat-model.md).

### Built on Forge

| Forge part | What it is for |
|---|---|
| `rovo:mcp` | The MCP server: tools `distill-run` (run a script), `distill-docs` (the script reference) and `distill-approve` (apply one suggestion, only if you switched on approving in the chat) |
| `rovo:agent` + `action` | The Distill agent in Rovo and its seven ready-made questions |
| `jira:globalPage` (UI Kit) | The Distill page: Try it, Approvals, Receipts, Connect your AI, Practice data |
| Forge storage (key-value) | Receipts, suggestions and your chat-approval switch |

| Permission | Why |
|---|---|
| `read:jira-work`, `read:jira-user` | Read work items and names, as you |
| `storage:app` | Keep receipts, suggestions and your chat-approval switch |
| `write:jira-work` | Only for changes **you** approve, and the practice data button. A script can never write |

## How is this different from Code Mode?

Letting an AI write a script instead of loading everything is a known idea, called Code Mode. Toolkits for it, such as
Cloudflare's, give developers the parts: a sandbox, connectors, and a runtime with approvals and logs to wire into
their own app. Distill is the finished product for Jira teams:

| | Code Mode toolkits | Distill |
|---|---|---|
| What you get | Parts for developers to build with | A Jira app you install |
| Whose access | Depends on how you wire it | Each person's own Jira access, never the app's |
| Approvals | In the runtime; you build the screen | Ready in Jira, in the exact words, for any AI client |
| Profile fields | Up to what you build | Removed before the script runs |
| An empty answer | Up to what you build | Distill says why it may be empty |
| Without any AI | Not the aim | Ready-made questions on a Jira page and in Rovo |
| Works with | Any API | Jira only |

## How it compares with Atlassian's Rovo MCP tools

We raced Distill against Atlassian's own Rovo MCP tools on 13 questions about a 169-ticket test project, with Claude
Haiku. Both were right in every run. On the questions that touch many work items, Distill's typical run used fewer
tokens (the units AI tools read and are billed in); on small questions they were about the same. The exact numbers,
where Distill lost in earlier rounds, and the limits of the test are in [docs/results.md](docs/results.md). Every
number there is rebuilt by script from the raw run logs. The logs hold private workspace data, so they are not in this
repository; `node test-data/check-claims.js` checks the numbers in this README against the scored results.

## Honest limits

- Each run has 20 seconds, 300 calls and at most 500 Jira requests. Very large sites need narrower questions.
- Jira only. Confluence is not included.
- Text in work items that reads like an order to an AI is marked as untrusted, but that marking is best effort. The
  real protection is that nothing changes without your approval.
- Forge's MCP module is in Preview.

Full list: [docs/evidence/LIMITATIONS.md](docs/evidence/LIMITATIONS.md).

<details>
<summary><b>What is in this repository</b></summary>

| Path | What it is |
|---|---|
| `distill-spike/` | The Forge app: sandbox (QuickJS in WebAssembly), Jira allow-list, MCP tools, Rovo agent, the Jira page, and its regression tests (`node distill-spike/tests/regression.mjs`) |
| `SKILL.md` | A skill file that teaches any AI agent when and how to use Distill (Apache-2.0) |
| `JUDGE-GUIDE.md` | Install and try it, step by step |
| `docs/results.md` | The results in one screen; `docs/results-explainer.html` is the full page |
| `docs/threat-model.md` | What Distill trusts, what it does not, and who can change what |
| `docs/next-teamwork-graph.md` | What could come next (not in this submission) |
| `docs/CODE-MODE-WEAKNESSES.md` | Known weaknesses of the Code Mode idea, and where Distill stands on each |
| `docs/evidence/` | How every number was made (`METHOD.md`), every race report, every limit (`LIMITATIONS.md`) |
| `test-data/` | Answer key, scorers and race scripts; `verify.js` re-scores everything when the raw logs are present |
| `bench/` | Replays the AI's real race scripts to check that a change to the app did not change any answer |
| `docs/legal/` | Privacy policy and terms of use |

</details>

<details>
<summary><b>Run it from source</b></summary>

You need Node 24, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) and a free
Atlassian developer site.

1. `cd distill-spike && npm install`
2. `forge register` (gives the copy your own app id), then `forge deploy`
3. `forge install --site <your-site>.atlassian.net --product jira`
4. Tests: `node tests/regression.mjs` (all should pass)

If you change permissions in the manifest, run `forge install --upgrade` and sign in again in your AI tool.

</details>

## Licence

Apache-2.0, see [LICENSE](LICENSE). The app's privacy policy and terms of use are in [docs/legal](docs/legal).

[install]: https://developer.atlassian.com/console/install/fb53a48a-0efd-4e41-a3d2-151a40c59ccd?signature=AYABeLhafx12kspkEAhSFdLfBQIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB8clgelqKVDvMJaQlueLR7wAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDF0evTm%2FEhuL%2BULIYgIBEIA7CKllWYkP8uNXWTsfPIJzJ%2FrYS83siECDbR8zZ%2FbSF%2B4iNzuUdJyFHMGGpsgItnNf6suepyVB9cMll7EAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEg1hWVHQnUQC7MiHftIYmVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM4WgruSaLR0ovbVvIAgEQgDv986J7epQSJPLSzW9EfZvXYwqQEo1FgPWGa8OyzkSPHaU7k6cIZjK7lIZEiT6Er3SwChH8XKUS53ocKQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXT%2Bp%2B5dYFP47E9kWM70t7sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzofaU38TD%2FUzjj%2BSkCARCAO8AsC0stkFjKzgZQyvHVFGSeLrDb5ijOjV6MSKycJr4NpQPPH%2FTTiLL8p%2BV3CCFDKNzCK98IEfu1uGHFAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAGrka7ozfACy1WtYYBHFND%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLrlMeNnpbqZsPY%2FA8UgYX8wjW8SHNfX9GpkwepJHC6oDrKIdmN%2FTZkcibDFTWt2kQOY9dsvaekUEVqhvadN%2BJWZ%2Bk%3D&product=jira
