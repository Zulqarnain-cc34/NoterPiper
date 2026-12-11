"""7-day Habitica prayer attendance — now part of the `prayer` plugin, not `habitica`
(see attendance.py's docstring for why). Habitica (tasks + prefs) is mocked; `now` is
engine-supplied."""

import json
from datetime import datetime, timedelta, timezone

from noterpiper.plugins.prayer import PrayerSource
from noterpiper.plugins.prayer.attendance import ATTENDANCE_VAR, attendance_summary

TZ = timezone(timedelta(hours=5))
AT_NUDGE = datetime(2026, 11, 16, 21, 34, tzinfo=TZ)
CONFIG = {"city": "Makkah", "country": "Saudi Arabia", "method": "4"}


def _tasks(habits=()):
    return {"habits": list(habits), "dailys": [], "todos": [], "rewards": []}


def _habit(text, history=()):
    return {"text": text, "frequency": "daily", "up": True, "history": list(history)}


def _ready(monkeypatch, tasks, prefs=None, timings=None):
    # Attendance must not depend on Aladhan succeeding — most tests don't care about
    # the prayer-time half of check(), but it still runs unconditionally.
    monkeypatch.setattr(
        "noterpiper.plugins.prayer.fetch_timings",
        lambda c, co, m, s: timings or {"Fajr": "05:00"},
    )
    monkeypatch.setattr("noterpiper.plugins.prayer.api.configured", lambda: True)
    monkeypatch.setattr("noterpiper.plugins.prayer.api.fetch_tasks_by_type", lambda: tasks)
    monkeypatch.setattr("noterpiper.plugins.prayer.api.fetch_user_prefs", lambda: prefs or {})


def _ms(y, m, d, hour=12):
    return datetime(y, m, d, hour, tzinfo=timezone.utc).timestamp() * 1000


NOW = datetime(2026, 11, 16, 21, 34, tzinfo=timezone.utc)  # "today" for attendance_summary tests


def test_a_logged_day_counts_as_attended_whether_scored_up_or_down():
    tasks = _tasks(
        habits=[_habit("Fajr", history=[{"date": _ms(2026, 11, 16)}, {"date": _ms(2026, 11, 15)}])]
    )
    summary = attendance_summary(tasks, NOW)
    assert summary["attended"] == 2
    assert summary["total"] == 7  # one prayer tracked × 7 days
    assert summary["percentage"] == round(2 / 7 * 100)


def test_a_day_with_no_history_entry_at_all_is_not_attended():
    tasks = _tasks(habits=[_habit("Fajr", history=[])])
    summary = attendance_summary(tasks, NOW)
    assert summary["attended"] == 0
    assert summary["total"] == 7


def test_common_transliteration_variants_match_with_zero_config():
    # confirmed against a live account where Dhuhr was actually named "Zohar"
    tasks = _tasks(habits=[_habit("Fajr"), _habit("Zohar"), _habit("Not a prayer")])
    summary = attendance_summary(tasks, NOW)
    assert summary["total"] == 14  # fajr + dhuhr(Zohar) found, not the unrelated habit


def test_a_config_override_name_is_matched_in_addition_to_the_builtins():
    tasks = _tasks(habits=[_habit("My Custom Isha Task")])
    assert attendance_summary(tasks, NOW) is None  # not found without the override
    summary = attendance_summary(tasks, NOW, prayer_name_overrides={"isha": "My Custom Isha Task"})
    assert summary["total"] == 7


def test_matching_is_case_insensitive_and_trims_whitespace():
    tasks = _tasks(habits=[_habit("  fajr  ")])
    assert attendance_summary(tasks, NOW)["total"] == 7


def test_returns_none_when_no_prayer_habits_are_found_at_all():
    assert attendance_summary(_tasks(), NOW) is None
    assert attendance_summary(_tasks(habits=[_habit("Unrelated habit")]), NOW) is None


def test_per_day_count_reflects_how_many_of_the_found_prayers_logged_that_day():
    tasks = _tasks(
        habits=[
            _habit("Fajr", history=[{"date": _ms(2026, 11, 16)}]),
            _habit("Asr", history=[]),
        ]
    )
    summary = attendance_summary(tasks, NOW)
    today = summary["days"][-1]
    assert today["count"] == 1
    assert today["of"] == 2


def test_a_late_night_entry_rolls_back_to_the_previous_day_before_day_start():
    # day_start=4, tz_offset_min=0: a 02:00 UTC tap belongs to the PREVIOUS Habitica day
    tasks = _tasks(habits=[_habit("Fajr", history=[{"date": _ms(2026, 11, 16, hour=2)}])])
    summary = attendance_summary(tasks, NOW, day_start=4, tz_offset_min=0)
    assert summary["days"][-1]["count"] == 0  # not today
    assert summary["days"][-2]["count"] == 1  # yesterday


def test_check_publishes_attendance_summary_as_a_side_effect(monkeypatch):
    _ready(monkeypatch, _tasks(habits=[_habit("Fajr", history=[{"date": _ms(2026, 11, 16)}])]))
    published = {}
    monkeypatch.setattr(
        "noterpiper.plugins.prayer.github_vars.publish_variable",
        lambda name, value: published.setdefault(name, value),
    )
    PrayerSource().check(AT_NUDGE, CONFIG)
    assert ATTENDANCE_VAR in published
    assert '"attended": 1' in published[ATTENDANCE_VAR]


def test_check_negates_the_raw_timezoneOffset_before_bucketing_days(monkeypatch):
    # Habitica stores timezoneOffset in the old moment.js .zone() convention
    # (negated-east) — a raw -300 (as on a real Asia/Karachi/UTC+5 account) means
    # the real offset to ADD is +300 minutes, not -300. Using the raw value
    # directly shifts early-UTC-morning entries (Fajr) a day into the past.
    entry_utc = _ms(2026, 11, 16, hour=1)  # 01:00 UTC == 06:00 local in UTC+5 — still "today"
    _ready(
        monkeypatch,
        _tasks(habits=[_habit("Fajr", history=[{"date": entry_utc}])]),
        prefs={"dayStart": 0, "timezoneOffset": -300},
    )
    published = {}
    monkeypatch.setattr(
        "noterpiper.plugins.prayer.github_vars.publish_variable",
        lambda name, value: published.setdefault(name, value),
    )
    PrayerSource().check(AT_NUDGE, CONFIG)
    today_count = json.loads(published[ATTENDANCE_VAR])["days"][-1]["count"]
    assert today_count == 1  # must land on TODAY, not get shifted back a day


def test_a_broken_attendance_publish_never_costs_real_prayer_notifications(monkeypatch):
    # Fajr "starts" 5 min before AT_NUDGE (21:34), with an after_start:5 rule — due right now.
    _ready(
        monkeypatch,
        _tasks(habits=[_habit("Fajr", history=[{"date": _ms(2026, 11, 16)}])]),
        timings={"Fajr": "21:29"},
    )
    monkeypatch.setattr(
        "noterpiper.plugins.prayer.github_vars.publish_variable",
        lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("boom")),
    )
    notes = PrayerSource().check(AT_NUDGE, {**CONFIG, "reminders": {"Fajr": {"after_start": 5}}})
    assert any(n.title == "Fajr" for n in notes)  # the real reminder still went out


def test_nothing_published_when_no_prayer_habits_are_tracked(monkeypatch):
    _ready(monkeypatch, _tasks())
    published = {}
    monkeypatch.setattr(
        "noterpiper.plugins.prayer.github_vars.publish_variable",
        lambda name, value: published.setdefault(name, value),
    )
    PrayerSource().check(AT_NUDGE, CONFIG)
    assert ATTENDANCE_VAR not in published


def test_attendance_runs_even_when_prayer_reminders_are_disabled(monkeypatch):
    _ready(monkeypatch, _tasks(habits=[_habit("Fajr", history=[{"date": _ms(2026, 11, 16)}])]))
    published = {}
    monkeypatch.setattr(
        "noterpiper.plugins.prayer.github_vars.publish_variable",
        lambda name, value: published.setdefault(name, value),
    )
    PrayerSource().check(AT_NUDGE, {**CONFIG, "enabled": False})
    assert ATTENDANCE_VAR in published


def test_attendance_is_skipped_when_its_own_flag_is_off(monkeypatch):
    _ready(monkeypatch, _tasks(habits=[_habit("Fajr", history=[{"date": _ms(2026, 11, 16)}])]))
    published = {}
    monkeypatch.setattr(
        "noterpiper.plugins.prayer.github_vars.publish_variable",
        lambda name, value: published.setdefault(name, value),
    )
    PrayerSource().check(AT_NUDGE, {**CONFIG, "attendance_enabled": False})
    assert ATTENDANCE_VAR not in published
