"""The completed-to-do archiver — merges fresh API data into the Gist's archive
without ever dropping a to-do that's already saved there."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import archive_completed_todos as archiver


def test_newly_completed_todos_are_added(monkeypatch):
    monkeypatch.setattr(archiver.api, "configured", lambda: True)
    monkeypatch.setattr(
        archiver.api,
        "fetch_completed_todos",
        lambda: [{"_id": "t1", "text": "Dotfiles", "dateCompleted": "2026-12-01"}],
    )
    monkeypatch.setattr(archiver, "load_archive", lambda gist_id, token: {})
    saved = {}
    monkeypatch.setattr(
        archiver, "save_archive", lambda gist_id, token, archive: saved.update(archive)
    )
    monkeypatch.setenv("GIST_ID", "g1")
    monkeypatch.setenv("GIST_TOKEN", "tok")

    assert archiver.main() == 0
    assert saved["t1"]["text"] == "Dotfiles"


def test_already_archived_todos_are_never_overwritten_or_dropped(monkeypatch):
    # Habitica later deletes t1 — it must survive in the archive regardless.
    monkeypatch.setattr(archiver.api, "configured", lambda: True)
    monkeypatch.setattr(archiver.api, "fetch_completed_todos", list)
    existing = {"t1": {"_id": "t1", "text": "Old poem"}}
    monkeypatch.setattr(archiver, "load_archive", lambda gist_id, token: existing)
    save_called = []
    monkeypatch.setattr(
        archiver, "save_archive", lambda gist_id, token, archive: save_called.append(archive)
    )
    monkeypatch.setenv("GIST_ID", "g1")
    monkeypatch.setenv("GIST_TOKEN", "tok")

    assert archiver.main() == 0
    assert not save_called  # nothing new → no write needed, but existing data is untouched


def test_missing_gist_credentials_exits_cleanly(monkeypatch):
    monkeypatch.delenv("GIST_ID", raising=False)
    monkeypatch.delenv("GIST_TOKEN", raising=False)
    assert archiver.main() == 0


def test_habitica_not_configured_exits_cleanly(monkeypatch):
    monkeypatch.setenv("GIST_ID", "g1")
    monkeypatch.setenv("GIST_TOKEN", "tok")
    monkeypatch.setattr(archiver.api, "configured", lambda: False)
    assert archiver.main() == 0
