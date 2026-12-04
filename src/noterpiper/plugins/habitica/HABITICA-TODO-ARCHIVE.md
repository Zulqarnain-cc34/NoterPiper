# Archiving completed to-dos

Habitica deletes completed to-dos 30 days after completion (90 days if you're
subscribed) — see the main [README](README.md#completed-to-dos-get-deleted).
`archive-todos.yml` copies anything newly completed into a **private Gist**,
keyed by task id, so a to-do is never lost even after Habitica's own cleanup
removes it.

It has no `schedule:` trigger of its own — GitHub's native cron for this
workflow was confirmed not to fire reliably (zero scheduled runs for days
after it was first added). It only runs on `workflow_dispatch`, same as
`prayers.yml`'s 2-minute loop — an external cron-job.org entry is what
actually triggers it daily. **Step 4 below is required, not optional,** or
this workflow will simply never run on its own.

It's a Gist rather than a file in this repo on purpose: NoterPiper is public,
and completed to-dos can carry personal text (notes, task names) you may not
want visible to anyone who finds the repo.

## One-time setup

1. **Create the private gist** (do this once, from your own machine or via
   `gh`):

   ```bash
   echo '{}' > habitica-todo-archive.json
   gh gist create habitica-todo-archive.json --desc "NoterPiper: archived Habitica completed to-dos (private, do not share)"
   ```

   The printed URL's last path segment is the gist id — e.g.
   `https://gist.github.com/you/THIS_PART_IS_THE_ID`.

2. **Create a token with just the `gist` scope** — GitHub → Settings →
   Developer settings → Personal access tokens → Tokens (classic) → check
   only `gist`. Don't reuse a broader token; this one only needs to read and
   write that single gist.

3. **Add both as repo secrets:**

   ```bash
   gh secret set GIST_ID --body "the-id-from-step-1"
   gh secret set GIST_TOKEN --body "the-token-from-step-2"
   ```

4. **Add a daily cron-job.org entry** — same account and token you already set
   up for `prayers.yml` in [SETUP](../../../../SETUP.md) work here too; the
   token just needs **Actions → Read and write** on this repo.

   | Field | Value |
   |---|---|
   | URL | `https://api.github.com/repos/<you>/<your-repo-name>/actions/workflows/archive-todos.yml/dispatches` |
   | Schedule | once a day, any time |
   | Request method | `POST` |
   | Request body | `{"ref":"main"}` |
   | Headers | same four as the `prayers.yml` entry (`Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, `Content-Type: application/json`) |

That's it — from its next scheduled fire (or trigger it immediately from the
Actions tab to confirm it works right away).

## Reading the archive back

The gist holds one JSON file, `habitica-todo-archive.json`, keyed by each
to-do's Habitica id: `{"text", "notes", "dateCompleted", "createdAt",
"value"}`. Open the gist directly, or `gh gist view <id> -f
habitica-todo-archive.json`.
