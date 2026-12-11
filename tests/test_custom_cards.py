"""The custom-card generator: collect each plugin's docs_card/card.js into a manifest +
docs/cards/<id>.js — the escape hatch for a plugin whose UI needs more than config_schema."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "src"))
import gen_custom_cards  # noqa: E402

from noterpiper import plugins  # noqa: E402
from noterpiper.engine.registry import discover_all  # noqa: E402


def test_manifest_includes_plugins_that_ship_a_docs_card():
    manifest = gen_custom_cards.build_manifest(discover_all(plugins))
    assert "ramadan" in manifest
    assert "habitica" in manifest


def test_a_plugin_without_a_docs_card_is_omitted():
    class Bare:
        id = "bare"

        def check(self, now, config):
            return []

    assert gen_custom_cards.build_manifest([Bare()]) == []


def test_manifest_is_sorted_for_a_stable_diff(tmp_path, monkeypatch):
    # Build two fake plugins on disk (as a real plugin's module dir would have) so
    # inspect.getfile() resolution is exercised for real, not mocked around.
    for name in ("zebra", "ant"):
        module_dir = tmp_path / name
        (module_dir / "docs_card").mkdir(parents=True)
        (module_dir / "__init__.py").write_text("")
        (module_dir / "docs_card" / "card.js").write_text("export function mount() {}\n")
    monkeypatch.syspath_prepend(str(tmp_path))
    import importlib

    sources = []
    for name in ("zebra", "ant"):
        mod = importlib.import_module(name)

        class Source:
            id = name

            def check(self, now, config):
                return []

        Source.__module__ = mod.__name__
        sources.append(Source())
    assert gen_custom_cards.build_manifest(sources) == ["ant", "zebra"]


def test_committed_manifest_and_cards_are_in_sync_with_the_generator():
    # Mirrors test_plugin_schema's drift guard: fails if someone edits a plugin's
    # docs_card/card.js (or adds/removes one) without regenerating:
    #     python scripts/gen_custom_cards.py
    committed = json.loads(gen_custom_cards.MANIFEST.read_text())
    generated = gen_custom_cards.build_manifest(discover_all(plugins))
    assert committed == generated, "docs/custom_cards.json is stale — run gen_custom_cards.py"
    for plugin_id in generated:
        src = gen_custom_cards._card_js(next(s for s in discover_all(plugins) if s.id == plugin_id))
        committed_js = (gen_custom_cards.CARDS_DIR / f"{plugin_id}.js").read_text()
        assert committed_js == src.read_text(), f"docs/cards/{plugin_id}.js is stale"
