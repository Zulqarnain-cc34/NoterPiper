# Archiving completed to-dos

Habitica deletes completed to-dos 30 days after completion (90 days if you're
subscribed) — see the main [README](README.md#completed-to-dos-get-deleted).
`archive-todos.yml`
runs daily and copies anything newly completed into a **private Gist**, keyed
by task id, so a to-do is never lost even after Habitica's own cleanup removes
it.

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

That's it — `archive-todos.yml` picks them up automatically on its next
scheduled run (or trigger it immediately from the Actions tab).

## Reading the archive back

The gist holds one JSON file, `habitica-todo-archive.json`, keyed by each
to-do's Habitica id: `{"text", "notes", "dateCompleted", "createdAt",
"value"}`. Open the gist directly, or `gh gist view <id> -f
habitica-todo-archive.json`.
