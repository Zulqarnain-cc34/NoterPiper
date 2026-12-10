"""publish_variable — the server-side half of the hero streak badge.

Never touches a real token; never raises, even on total failure, since a publish
is always a side effect of something that matters more (the actual nudge)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from noterpiper import github_vars


def test_does_nothing_without_a_variables_token(monkeypatch):
    monkeypatch.delenv("VARIABLES_TOKEN", raising=False)
    monkeypatch.setenv("GITHUB_REPOSITORY", "me/repo")
    calls = []
    monkeypatch.setattr(github_vars.net, "request", lambda *a, **kw: calls.append(a))
    github_vars.publish_variable("X", "1")
    assert not calls


def test_patches_the_existing_variable(monkeypatch):
    monkeypatch.setenv("VARIABLES_TOKEN", "tok")
    monkeypatch.setenv("GITHUB_REPOSITORY", "me/repo")
    calls = []
    monkeypatch.setattr(
        github_vars.net, "request", lambda url, **kw: calls.append((url, kw["method"]))
    )
    github_vars.publish_variable("HABITICA_STREAK_SUMMARY", '{"streak":1}')
    assert calls == [
        ("https://api.github.com/repos/me/repo/actions/variables/HABITICA_STREAK_SUMMARY", "PATCH")
    ]


def test_falls_back_to_create_when_the_variable_does_not_exist_yet(monkeypatch):
    monkeypatch.setenv("VARIABLES_TOKEN", "tok")
    monkeypatch.setenv("GITHUB_REPOSITORY", "me/repo")
    calls = []

    def fake_request(url, **kw):
        calls.append((url, kw["method"]))
        if kw["method"] == "PATCH":
            raise RuntimeError("404")
        return b""

    monkeypatch.setattr(github_vars.net, "request", fake_request)
    github_vars.publish_variable("X", "1")
    assert calls == [
        ("https://api.github.com/repos/me/repo/actions/variables/X", "PATCH"),
        ("https://api.github.com/repos/me/repo/actions/variables", "POST"),
    ]


def test_total_failure_never_raises(monkeypatch, capsys):
    monkeypatch.setenv("VARIABLES_TOKEN", "tok")
    monkeypatch.setenv("GITHUB_REPOSITORY", "me/repo")
    monkeypatch.setattr(
        github_vars.net,
        "request",
        lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("down")),
    )
    github_vars.publish_variable("X", "1")  # must not raise
    assert "[warn]" in capsys.readouterr().out
