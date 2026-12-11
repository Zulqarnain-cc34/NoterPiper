"""7-day prayer attendance from Habitica (phone page's consistency card).

Attendance is tracked as 5 Habitica habits, one per prayer, each with both a +
(prayed in jamaah) and - (prayed alone) side. "Attended"
means either side was tapped that day; a day with no tap at all has no history
entry, which is exactly Habitica's own semantics for a habit (verified against
habitica/common/script/ops/scoreTask.js): a day is only added to `history` when
it's actually scored, one entry per Habitica-day, never backfilled for a skipped day.

This lives in the `prayer` plugin, not `habitica`, because it's fundamentally a
prayer-tracking feature that happens to read its data from Habitica — not a generic
Habitica-integration concern. `habitica`'s own plugin knows nothing about prayers.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

ATTENDANCE_VAR = "HABITICA_ATTENDANCE_SUMMARY"  # repo Variable the phone page's card reads
ATTENDANCE_DAYS = 7

PRAYER_ORDER = ("fajr", "dhuhr", "asr", "maghrib", "isha")
# Common transliteration variants, so a stock Habitica setup matches with zero config —
# confirmed against a live account where Dhuhr was actually named "Zohar".
DEFAULT_PRAYER_ALIASES: dict[str, tuple[str, ...]] = {
    "fajr": ("fajr",),
    "dhuhr": ("dhuhr", "zuhr", "zohar", "zuhar", "duhr", "thuhr"),
    "asr": ("asr",),
    "maghrib": ("maghrib", "magrib"),
    "isha": ("isha", "ishaa", "esha"),
}


def _habitica_day(date_ms: float, day_start: int, tz_offset_min: int) -> date:
    """Which Habitica calendar day a raw history-entry timestamp belongs to — shift
    into the user's local time, then roll back a day if it's before their dayStart
    hour. Mirrors Habitica's own _lastHistoryEntryWasToday bucketing exactly."""
    utc_dt = datetime.fromtimestamp(date_ms / 1000, tz=timezone.utc)
    local_dt = utc_dt + timedelta(minutes=tz_offset_min)
    if local_dt.hour < day_start:
        local_dt -= timedelta(days=1)
    return local_dt.date()


def _match_prayer_habits(habits: list[dict], overrides: dict[str, str] | None) -> dict[str, dict]:
    """{prayer_key: habit_task}, for whichever of the 5 prayers has a habit whose
    (trimmed, lowercased) name matches a built-in alias or a config override."""
    overrides = overrides or {}
    found: dict[str, dict] = {}
    for key in PRAYER_ORDER:
        names = set(DEFAULT_PRAYER_ALIASES[key])
        override = overrides.get(key)
        if override:
            names.add(str(override).strip().lower())
        for h in habits:
            if str(h.get("text", "")).strip().lower() in names:
                found[key] = h
                break
    return found


def attendance_summary(
    tasks: dict,
    now: datetime,
    day_start: int = 0,
    tz_offset_min: int = 0,
    prayer_name_overrides: dict[str, str] | None = None,
    days: int = ATTENDANCE_DAYS,
) -> dict | None:
    """Rolling `days`-day prayer attendance across whichever prayer habits are
    found. Returns None if none are found at all — the feature stays silent rather
    than guessing at prayers that were never configured."""
    found = _match_prayer_habits(tasks.get("habits", []), prayer_name_overrides)
    if not found:
        return None

    attended_days_by_prayer = {
        key: {
            _habitica_day(e["date"], day_start, tz_offset_min)
            for e in habit.get("history", [])
            if e.get("date") is not None
        }
        for key, habit in found.items()
    }
    today = _habitica_day(now.timestamp() * 1000, day_start, tz_offset_min)
    window = [today - timedelta(days=i) for i in range(days - 1, -1, -1)]  # oldest → newest
    per_day = [
        sum(1 for attended in attended_days_by_prayer.values() if day in attended) for day in window
    ]

    attended = sum(per_day)
    total = len(found) * days
    return {
        "percentage": round(attended / total * 100) if total else 0,
        "attended": attended,
        "total": total,
        "days": [
            {"weekday": d.strftime("%a")[0], "count": c, "of": len(found)}
            for d, c in zip(window, per_day, strict=True)
        ],
    }
