# Distill: guide for judges

> Questions while judging: the "Support service desk" link on the install screen. Jira may call projects "spaces";
> this guide and the app say "project". Every claim in the table below can be checked on
> your own site. The token comparison comes from our own test; its numbers and limits are in
> [docs/results.md](docs/results.md).

## What Distill is, in three sentences

AI assistants need Jira context to help a team ship, and today they usually get it by pulling whole work items into
the chat to answer one question. With Distill the AI sends a short script instead; it runs inside Atlassian as you
(never as the app), with profile fields (email address, avatar, time zone, locale) removed before it runs and any
email address in work item text hidden on the way out, and only the short answer comes back. The AI can only suggest
changes, which you approve, and every question you run leaves a receipt you can re-run later, so a team can let AI
help and still ship with confidence.

## Try it in about 10 minutes (no AI tool needed)

1. **Install** Distill on your Jira site with this link: [install Distill](https://developer.atlassian.com/console/install/fb53a48a-0efd-4e41-a3d2-151a40c59ccd?signature=AYABeLhafx12kspkEAhSFdLfBQIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB8clgelqKVDvMJaQlueLR7wAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDF0evTm%2FEhuL%2BULIYgIBEIA7CKllWYkP8uNXWTsfPIJzJ%2FrYS83siECDbR8zZ%2FbSF%2B4iNzuUdJyFHMGGpsgItnNf6suepyVB9cMll7EAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEg1hWVHQnUQC7MiHftIYmVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM4WgruSaLR0ovbVvIAgEQgDv986J7epQSJPLSzW9EfZvXYwqQEo1FgPWGa8OyzkSPHaU7k6cIZjK7lIZEiT6Er3SwChH8XKUS53ocKQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXT%2Bp%2B5dYFP47E9kWM70t7sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzofaU38TD%2FUzjj%2BSkCARCAO8AsC0stkFjKzgZQyvHVFGSeLrDb5ijOjV6MSKycJr4NpQPPH%2FTTiLL8p%2BV3CCFDKNzCK98IEfu1uGHFAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAGrka7ozfACy1WtYYBHFND%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLrlMeNnpbqZsPY%2FA8UgYX8wjW8SHNfX9GpkwepJHC6oDrKIdmN%2FTZkcibDFTWt2kQOY9dsvaekUEVqhvadN%2BJWZ%2Bk%3D&product=jira) (you must be an admin of the site; a free Atlassian developer site works). The install takes about 2 minutes: wait
   for "Installation successful". Why it asks to write to Jira: only
   for changes **you** approve, and for the practice data button. By default an AI can only suggest, and you approve in
   Jira.
2. In Jira, open **Apps > Distill** (Apps is in the left sidebar). If your site has work items, the first screen
   already shows a real answer: the work in progress that is overdue or has waited longest, in whichever project was
   updated most recently. To use practice data instead (or on an empty site), open the **Practice data** tab, pick a
   project and press **Add 60 practice work items** (about 2 minutes; you need to be able to create and delete work
   items in that project, which you can on your own developer site). Then pick that project on **Try it**.
3. On the **Try it** tab, pick another project (type to search) or question, change a field (a word, how many to list) and press
   **Run**.
   - The answer is a table: work item keys link to Jira, statuses are coloured. **Show raw answer** shows the exact
     data.
   - **What stayed private** shows how much Jira data was read inside Atlassian, how big the answer is, how many
     profile fields were removed, and the time; every run is made as you.
   - **Show what will run** shows the exact instructions. You can change them and run your own version.
4. Try a mistake on purpose: pick "Who is holding the most open work?" and open **Show what will run**. In the box,
   find the text `statusCategory != Done` and replace that whole piece with `status = "Doen"` (a status name spelled
   wrong on purpose), then press **Run**. Jira itself would just answer zero with no
   error; Distill shows a yellow **Check the question** box: no status named "Doen" exists, followed by the statuses on
   your site.
5. Pick **Suggest a reminder on the most overdue open work item** and press **Run**. The **Approvals (1)** tab shows
   the comment, as you would post it. Approve it (the comment is added to that work item on your site, as you) or
   Reject it (nothing changes).
6. Open the **Receipts** tab. Each question you ran has a receipt, named by the question (or "Your own instructions" if you
   changed the script, "Approved changes" for an approval), with an id (an AI quotes
   this id with its answer). The answer shown when the page first opens leaves no receipt, so press **Run** at least
   once first. Press **Re-run now**: Distill runs the same instructions again and tells you whether the answer is the same.

## What to look for

| Claim | Where you can see it |
|---|---|
| Reads Jira as you, never more | Try it, question "What can Distill see as me?": your name, the projects you can see, and "Email visible to script: no" |
| Runs as you, never as the app | What stayed private: "Ran as you, never as the app". Distill has no fallback to the app's own access (it refuses to run if it cannot read as you) |
| Raw work items stay inside Atlassian; only what the script returns comes out | What stayed private: KB read inside Atlassian vs the size of the answer |
| Profile fields (email address, avatar, time zone, locale) removed before the instructions run; email addresses in work item text hidden on the way out | What stayed private: profile fields removed; a line appears when an email address was hidden (optional; the practice data has none: type a word and right after it an address like a@example.com into a work item description, wait a minute for Jira's search to catch up, then run "Which work items mention a word, and where?" for that word) |
| AI can only suggest, you decide | Approvals tab (step 5). Optional and off by default: the switch there that lets you approve inside your AI chat instead |
| Answers can be checked later | Receipts tab, Re-run now |
| Mistakes are not reported as "0" | Step 4 above |
| A person with less access gets less | Our permission test with a second user: passed ([docs/evidence/PERM-REPORT.md](docs/evidence/PERM-REPORT.md)) |

## Optional: use it from your own AI assistant

This is how Distill is meant to be used day to day, but it takes some setup. Short on time? Steps 1 to 6 above show
everything. It needs three one-time steps:

1. A site admin turns Distill on for AI tools: **admin.atlassian.com > Apps > Sites > your site > Connected apps > Distill**, then press
   **Enable tools** ("Expose tools to MCP-compatible apps"). The **Connect your AI** tab on the Distill page links to Atlassian Administration and
   shows this path.
2. Each person opens **Apps > Distill** in Jira once (this gives Distill permission to read Jira as you).
3. Add this MCP server to your AI tool and sign in with your Atlassian account:
   `https://mcp.atlassian.com/forge/fb53a48a-0efd-4e41-a3d2-151a40c59ccd` (the same address for every site and every
   environment: it is the app id, and each site reaches the version installed there)
   - Claude Code: `claude mcp add --transport http distill <address>`, then `/mcp`, choose distill, Authenticate.
   - claude.ai: Settings > Connectors > Add custom connector, paste the address. Cursor and others: the **Connect your
     AI** tab shows a ready-made snippet for each.

Then ask a question that needs many work items, for example "Which work in progress has waited longest for an update in
project CHK?" (use your own project key). The AI writes one script; Distill runs it and returns a small answer plus the same stats you saw in
Try it, and a receipt id you can find on the Receipts tab.

## Honest limits

- Each run has 20 seconds, 300 calls and at most 500 Jira requests; very large sites need narrower questions.
- Distill reads Jira only (Confluence is not included).
- Text in work items that reads like an order to an AI is marked as untrusted, but this marking is best effort.
- Measured against Atlassian's own Rovo MCP on 13 questions with Claude Haiku, both were correct; by median total
  tokens Distill used fewer on the questions that touch many work items and about the same on small ones (full numbers and method: [docs/results.md](docs/results.md)).
