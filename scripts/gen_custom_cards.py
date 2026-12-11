#!/usr/bin/env python3
"""Generate docs/custom_cards.json + docs/cards/<id>.js from each plugin's custom card.

A plugin that needs richer UI than `config_schema` can express ships its own
`docs_card/card.js` (a module exporting `mount(container, ctx)`, and optionally
`title`/`ownTab`/`icon`) next to its Source. This script finds every discovered
plugin's `docs_card/card.js` and copies it to `docs/cards/<id>.js`; the manifest is
just the list of ids that have one — all the per-card metadata lives in the JS module
itself (one file, one source of truth), not split across Python and JS. A plugin with
a custom card needs **zero app wiring** either, same as `config_schema` plugins.

Run it whenever a plugin's custom card changes:

    python scripts/gen_custom_cards.py
"""

from __future__ import annotations

import inspect
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from noterpiper import plugins  # noqa: E402
from noterpiper.engine.registry import discover_all  # noqa: E402

MANIFEST = ROOT / "docs" / "custom_cards.json"
CARDS_DIR = ROOT / "docs" / "cards"


def _card_js(source) -> Path | None:
    """The source's sibling docs_card/card.js, if it ships one."""
    try:
        module_dir = Path(inspect.getfile(type(source))).resolve().parent
    except TypeError:  # a built-in/synthetic class with no source file
        return None
    card = module_dir / "docs_card" / "card.js"
    return card if card.is_file() else None


def build_manifest(sources) -> list[str]:
    """Ids of every plugin that ships a docs_card/card.js, sorted for a stable diff."""
    return sorted(s.id for s in sources if _card_js(s) is not None)


def write_cards(sources) -> None:
    CARDS_DIR.mkdir(parents=True, exist_ok=True)
    kept = set()
    for s in sources:
        card = _card_js(s)
        if card is not None:
            shutil.copyfile(card, CARDS_DIR / f"{s.id}.js")
            kept.add(f"{s.id}.js")
    for stale in CARDS_DIR.glob("*.js"):
        if stale.name not in kept:
            stale.unlink()


def main() -> int:
    sources = discover_all(plugins)
    manifest = build_manifest(sources)
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    write_cards(sources)
    print(
        f"wrote {MANIFEST.relative_to(ROOT)} + docs/cards/ "
        f"({len(manifest)} plugins: {', '.join(sorted(manifest)) or '(none)'})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
