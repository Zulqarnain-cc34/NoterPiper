"""Gym reminders — a once-a-day nudge at a time you set. Off by default.

The reference plugin for the **custom card** extension point (see
PLUGIN-AUTHORING.md §5.5): instead of a `config_schema`, it ships a
`docs_card/card.js` that renders its own phone-page UI with no app code to edit —
including its own dedicated tab (`ownTab`), not just a card in the shared area.
"""

from __future__ import annotations

from datetime import datetime

from ...engine import Notification
from .._common import due_now as _due_now


class GymSource:
    id = "gym"  # also its config-slice key
    defaults = {"enabled": False, "time": "18:00"}

    def check(self, now: datetime, config: dict) -> list[Notification]:
        if not config.get("enabled", False):  # opt-in; off by default
            return []
        if not _due_now(now, str(config.get("time") or "18:00"), window=5):
            return []
        return [Notification("Gym", "Leg day \U0001f4aa", priority="default", dedup_key="gym")]
