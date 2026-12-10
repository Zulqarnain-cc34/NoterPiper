"""Publish a repo Actions Variable from inside a workflow run.

Lets a plugin hand a small, non-secret value (e.g. today's best Habitica streak)
to the phone config page without ever exposing a real credential to the browser —
the page already reads repo Variables with the user's own token (see
`docs/page.js`'s `ghGetVar`); this is the write side.

Needs `VARIABLES_TOKEN`: a fine-grained PAT scoped to this repo with Variables →
Read and write. The workflow's own `GITHUB_TOKEN` cannot do this — confirmed with
a live 403 even with `permissions: actions: write` declared; GitHub's Variables API
isn't covered by any `GITHUB_TOKEN` permission scope, only a real PAT, exactly like
the phone page's own `PRAYER_CITY` write. See HABITICA-TODO-ARCHIVE.md-style setup
in the Habitica plugin's README for how to make one.

Never raises — a publish failure must not cost the notifications this run exists
to send. Silently does nothing if `VARIABLES_TOKEN` isn't set (e.g. local runs, or
a deployer who hasn't opted into the streak badge).
"""

from __future__ import annotations

import json
import os

from . import net

API = "https://api.github.com"


def publish_variable(name: str, value: str) -> None:
    token = os.environ.get("VARIABLES_TOKEN")
    repo = os.environ.get("GITHUB_REPOSITORY")  # "owner/repo" — set by Actions automatically
    if not token or not repo:
        return
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
    }
    url = f"{API}/repos/{repo}/actions/variables/{name}"
    body = json.dumps({"name": name, "value": value}).encode()
    try:
        net.request(url, data=body, headers=headers, method="PATCH")
    except Exception:
        try:
            net.request(
                f"{API}/repos/{repo}/actions/variables",
                data=body,
                headers=headers,
                method="POST",
            )
        except Exception as e:
            print(f"[warn] publish_variable({name!r}) failed: {e}")
