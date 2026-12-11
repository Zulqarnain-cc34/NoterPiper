"""Prayer-reminder source — the first plugin.

The prayer-time logic behind the Source contract: fetch today's times (Aladhan),
work out each prayer's reminder moment from its rule, and return the ones due *now*.
`now` is supplied by the engine (timezone-aware), so this is pure and testable.

Also publishes the optional 7-day Habitica prayer-attendance summary (see
`attendance.py`) as a side effect of `check()` — isolated so a publish failure never
costs the real prayer-time notifications this plugin exists to send.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
from datetime import datetime, timedelta

from ... import api, github_vars, net
from ...engine import Notification
from .._common import due_at as _due
from .._common import fmt as _fmt
from .._common import to_dt as _to_dt
from .attendance import ATTENDANCE_VAR, attendance_summary

# When each prayer STARTS and when its window ENDS (ends when the next one starts).
# Isha's end is madhab-dependent — see MADHABS below; this entry is the fallback.
STARTS_AT = {"Fajr": "Fajr", "Zohar": "Dhuhr", "Asr": "Asr", "Maghrib": "Maghrib", "Isha": "Isha"}
ENDS_AT = {
    "Fajr": "Sunrise",
    "Zohar": "Asr",
    "Asr": "Maghrib",
    "Maghrib": "Isha",
    "Isha": "Midnight",
}
DEFAULT_RULE = {"before_end": 30}
WINDOW_MIN = 5  # fire if a run lands within this many minutes after the reminder time
DEFAULT_REMINDERS = {
    "Fajr": {"before_end": 30},
    "Zohar": {"before_end": 30},
    "Asr": {"before_end": 30},
    "Maghrib": {"before_end": 30},
    "Isha": {"after_start": 60},
}

# One setting drives every madhab-sensitive choice in this plugin, so picking a madhab
# fixes all of them together — not two separate knobs (an Asr setting and an Isha
# setting) a user has to discover and reconcile by hand:
#   - asr_school: Aladhan's own Asr juristic-method parameter. "0" Shafi'i/standard
#     (shadow length = object length; also used in practice by Maliki/Hanbali). "1"
#     Hanafi (shadow length = 2x object), noticeably later. INDEPENDENT of `method`
#     (the Fajr/Isha angle convention, e.g. method "1" = Univ. of Islamic Sciences,
#     Karachi) — Aladhan does not infer one from the other, so a Karachi-style method
#     does NOT imply Hanafi Asr on its own.
#   - isha_end: which already-fetched timing marks Isha's displayed end. Hanafi holds
#     there's no midnight cutoff — Isha stays valid until Fajr. The other schools'
#     preferred-time view ends around Islamic midnight.
MADHABS = {
    "hanafi": {"asr_school": "1", "isha_end": "Fajr"},
    "standard": {"asr_school": "0", "isha_end": "Midnight"},  # Shafi'i / Maliki / Hanbali
}
DEFAULT_MADHAB = "hanafi"

# Every axis a madhab preset can set, and the raw values a direct config.json
# override may use for it — this table is the ONLY place that knows the axes
# exist. A future axis (say Aladhan adds a third juristic parameter) is one new
# line here and one new key in each MADHABS preset — nothing else in this file
# changes, because _resolve_profile below is generic over whatever's in here.
AXIS_VALUES: dict[str, tuple[str, ...]] = {
    "asr_school": ("0", "1"),
    "isha_end": ("Fajr", "Midnight"),
}


def _madhab_profile(name) -> dict:
    """The chosen madhab's settings, falling back to the default on anything
    unrecognized — a config typo must not crash the whole prayer plugin."""
    return MADHABS.get(str(name).strip().lower(), MADHABS[DEFAULT_MADHAB])


def _resolve_profile(config: dict) -> dict:
    """The madhab's profile, with every axis in AXIS_VALUES individually
    overridable by a same-named raw config key. `madhab` alone is the common
    case (one coherent default); a raw override like `asr_school` or `isha_end`
    is an opt-in escape hatch for mixing axes instead of picking one of the
    bundled presets — never UI-exposed (that would reintroduce the two-
    disconnected-knobs problem for the common case), but a real, honest
    parameter for anyone editing config.json directly. An override with an
    unrecognized value is ignored, same crash-proof fallback as an unrecognized
    `madhab` itself — never a typo that breaks the plugin."""
    profile = dict(
        _madhab_profile(config.get("madhab", DEFAULT_MADHAB))
    )  # copy — don't mutate MADHABS
    for axis, valid_values in AXIS_VALUES.items():
        raw = config.get(axis)
        if raw is None:
            continue
        match = next((v for v in valid_values if v.lower() == str(raw).strip().lower()), None)
        if match is not None:
            profile[axis] = match
    return profile


def _reminder_dt(prayer: str, timings: dict, ref: datetime, rules: dict, ends_at: dict) -> datetime:
    rule = rules.get(prayer, DEFAULT_RULE)
    if "after_start" in rule:
        return _to_dt(timings[STARTS_AT[prayer]], ref) + timedelta(minutes=int(rule["after_start"]))
    return _to_dt(timings[ends_at[prayer]], ref) - timedelta(
        minutes=int(rule.get("before_end", 30))
    )


def fetch_timings(
    city: str, country: str, method: str, school: str = MADHABS[DEFAULT_MADHAB]["asr_school"]
) -> dict:
    """Today's prayer times for the city from Aladhan. Raises a clear, location-free
    error (public logs) if the request is rejected or the response is unusable.

    `school` is Aladhan's own Asr-juristic-method parameter — PrayerSource resolves it
    from the user's `madhab` setting before calling this; it's exposed directly here
    for testability and because it's the literal Aladhan vocabulary."""
    url = "https://api.aladhan.com/v1/timingsByCity?" + urllib.parse.urlencode(
        {"city": city, "country": country, "method": method, "school": school}
    )
    try:
        payload = net.get_json(url)
    except urllib.error.HTTPError as e:
        if e.code < 500:
            raise RuntimeError(
                f"Aladhan rejected the configured location (HTTP {e.code}). "
                f"Check your city / country / method."
            ) from e
        raise
    data = payload.get("data") if isinstance(payload, dict) else None
    timings = data.get("timings") if isinstance(data, dict) else None
    if not isinstance(timings, dict):
        raise RuntimeError("Aladhan returned no usable prayer times for the configured location.")
    return timings


def _publish_attendance(now: datetime, config: dict) -> None:
    """Publish the 7-day Habitica prayer-attendance summary, if Habitica's configured
    and matching habits exist. Costs two extra Habitica API calls (tasks + prefs) on
    top of whatever the `habitica` plugin itself already does — a deliberate, small
    cost for keeping attendance logic where it belongs (see attendance.py), isolated
    from the real prayer-time notifications: a failure here never costs those."""
    if not api.configured():
        return
    try:
        tasks = api.fetch_tasks_by_type()
        prefs = api.fetch_user_prefs()
        summary = attendance_summary(
            tasks,
            now,
            int(prefs.get("dayStart") or 0),
            # Habitica stores this in the old moment.js .zone() convention
            # (negated-east) — negate it back to a real UTC offset to add.
            -int(prefs.get("timezoneOffset") or 0),
            config.get("attendance_names"),
        )
        if summary:
            github_vars.publish_variable(ATTENDANCE_VAR, json.dumps(summary))
    except Exception as e:
        print(f"[warn] attendance summary publish skipped: {e}")


class PrayerSource:
    id = "prayer"
    wants_location = True  # city/country/method/timezone come from the shared location
    defaults = {
        "enabled": True,
        "window": WINDOW_MIN,
        "reminders": DEFAULT_REMINDERS,
        "madhab": DEFAULT_MADHAB,  # "hanafi" (default) or "standard" — drives Asr + Isha together
        "asr_school": None,  # advanced override: "0" or "1" — beats whatever `madhab` implies
        "isha_end": None,  # advanced override: "Fajr" or "Midnight" — beats whatever `madhab` implies
        "attendance_enabled": True,  # 7-day Habitica attendance card — on if Habitica's configured
        "attendance_names": {},  # per-prayer habit-name override, e.g. {"dhuhr": "Zuhr"}
    }

    def check(self, now: datetime, config: dict) -> list[Notification]:
        # Independent of the main switch below: attendance has its own on/off and
        # doesn't depend on Aladhan, so it still runs if prayer-time reminders are off.
        if config.get("attendance_enabled", True):
            _publish_attendance(now, config)
        if not config.get("enabled", True):  # same off-switch every other plugin has
            return []
        profile = _resolve_profile(config)
        timings = fetch_timings(
            config.get("city"), config.get("country"), config.get("method"), profile["asr_school"]
        )
        ends_at = {**ENDS_AT, "Isha": profile["isha_end"]}
        rules = config.get("reminders", {})
        window = int(config.get("window", WINDOW_MIN))
        out: list[Notification] = []
        for prayer in STARTS_AT:
            try:
                remind = _reminder_dt(prayer, timings, now, rules, ends_at)
            except (KeyError, ValueError, TypeError):
                continue  # bad rule / missing timing → skip this one
            if not _due(remind, now, window):
                continue
            try:
                end = _to_dt(timings[ends_at[prayer]], now)
                while end < remind:
                    end += timedelta(days=1)
                body = f"Time to pray · ends {_fmt(end)}"
            except (KeyError, ValueError, TypeError):
                body = "Time to pray"  # end time unavailable — still remind
            out.append(
                Notification(prayer, body, priority="max", tags=("mosque",), dedup_key=prayer)
            )
        return out
