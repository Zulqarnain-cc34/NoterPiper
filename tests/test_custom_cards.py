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
    assert manifest["gym"] == {"title": "Gym"}


def test_a_plugin_without_a_docs_card_is_omitted():
    class Bare:
        id = "bare"

        def check(self, now, config):
            return []

    assert gen_custom_cards.build_manifest([Bare()]) == {}


def test_card_title_defaults_to_the_capitalized_id(tmp_path, monkeypatch):
    # A plugin with no explicit card_title falls back to id.capitalize() — build a real
    # docs_card/card.js on disk (as a real plugin's module dir would have) so
    # inspect.getfile() resolution is exercised for real, not mocked around.
    module_dir = tmp_path / "widget"
    (module_dir / "docs_card").mkdir(parents=True)
    fake_module = module_dir / "__init__.py"
    fake_module.write_text("")
    (module_dir / "docs_card" / "card.js").write_text("export function mount() {}\n")
    monkeypatch.syspath_prepend(str(tmp_path))
    import importlib

    widget = importlib.import_module("widget")

    class Widget:
        id = "widget"

        def check(self, now, config):
            return []

    Widget.__module__ = widget.__name__
    manifest = gen_custom_cards.build_manifest([Widget()])
    assert manifest == {"widget": {"title": "Widget"}}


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
