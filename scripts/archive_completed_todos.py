#!/usr/bin/env python3
"""Archive completed to-dos into a private Gist before Habitica deletes them.

Habitica auto-deletes completed to-dos 30 days after completion (90 for
subscribers) — see the plugin's README. This fetches whatever's still there via
the API, merges it into a private Gist's JSON file (keyed by task id, so a
to-do already archived is never lost even once Habitica itself deletes it),
and writes the result back. Run on a schedule, well inside the 30-day window.

  HABITICA_API_TOKEN / HABITICA_USER_ID   same creds as the rest of NoterPiper
  GIST_TOKEN   a GitHub token with the `gist` scope
  GIST_ID      the target gist's id (see HABITICA-TODO-ARCHIVE.md to create one)
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from noterpiper import api, net

GIST_API = "https://api.github.com/gists"
ARCHIVE_FILENAME = "habitica-todo-archive.json"
FIELDS = ("_id", "text", "notes", "dateCompleted", "createdAt", "value")


def _gist_headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
    }


def load_archive(gist_id: str, token: str) -> dict[str, dict]:
    gist = net.get_json(f"{GIST_API}/{gist_id}", headers=_gist_headers(token))
    content = gist["files"].get(ARCHIVE_FILENAME, {}).get("content", "{}")
    return json.loads(content) if content.strip() else {}


def save_archive(gist_id: str, token: str, archive: dict[str, dict]) -> None:
    body = json.dumps(
        {
            "files": {
                ARCHIVE_FILENAME: {"content": json.dumps(archive, indent=2, ensure_ascii=False)}
            }
        }
    ).encode()
    net.request(f"{GIST_API}/{gist_id}", data=body, headers=_gist_headers(token), method="PATCH")


def main() -> int:
    gist_id = os.environ.get("GIST_ID")
    gist_token = os.environ.get("GIST_TOKEN")
    if not gist_id or not gist_token:
        print("GIST_ID / GIST_TOKEN not set — nowhere to archive to, exiting")
        return 0
    if not api.configured():
        print("Habitica not configured — nothing to fetch, exiting")
        return 0

    todos = api.fetch_completed_todos()
    archive = load_archive(gist_id, gist_token)
    added = 0
    for t in todos:
        tid = t.get("_id")
        if tid and tid not in archive:
            archive[tid] = {k: t.get(k) for k in FIELDS}
            added += 1

    if added:
        save_archive(gist_id, gist_token, archive)
    print(f"{added} newly archived, {len(archive)} total in the archive")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
