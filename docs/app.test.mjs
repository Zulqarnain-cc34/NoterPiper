import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CITIES,
  COUNTRIES,
  decodeContent,
  encodeContent,
  fmtClock,
  fmtCountdown,
  fromConfig,
  isStale,
  maxOffset,
  minutesUntil,
  nextPrayer,
  parseWhitelist,
  prayerWindows,
  resolveState,
  toConfig,
  validTime,
} from './app.js';

test('toConfig writes the keyed shape — habitica section, reminders under prayer', () => {
  const c = toConfig({
    city: 'Makkah',
    country: 'Saudi Arabia',
    method: '4',
    timezone: 'Asia/Riyadh',
    reminders: { Isha: { after_start: 60 } },
    nudgeTime: '21:30',
    nudgeEnabled: false,
  });
  assert.equal(c.habitica.enabled, false);
  assert.equal(typeof c.habitica.enabled, 'boolean');
  assert.equal(c.habitica.time, '21:30');
  assert.deepEqual(c.prayer.reminders, { Isha: { after_start: 60 } }); // reminders live under prayer
  assert.equal(c.nudge, undefined); // legacy section dropped on save
  assert.equal(c.reminders, undefined); // legacy top-level reminders dropped
  assert.equal(c.city, 'Makkah');
});

test('fromConfig/toConfig migrates a legacy file to keyed + preserves unknown keys', () => {
  const legacy = {
    city: 'X',
    country: 'Y',
    method: '1',
    timezone: 'Z',
    reminders: { Isha: { after_start: 60 } },
    nudge: { time: '21:30', enabled: true },
    _future: 'keep',
  };
  const back = toConfig(fromConfig(legacy), legacy);
  assert.equal(back._future, 'keep'); // unknown top-level key survives
  assert.equal(back.habitica.enabled, true); // nudge -> habitica
  assert.deepEqual(back.prayer.reminders, { Isha: { after_start: 60 } });
  assert.equal(back.nudge, undefined); // legacy removed
  assert.equal(back.reminders, undefined);
  assert.equal(back.city, 'X');
});

test('fromConfig reads the at-risk streak — keyed habitica, and legacy nudge', () => {
  assert.equal(fromConfig({}).nudgeStreakRisk, 7); // default
  assert.equal(fromConfig({ habitica: { streak_risk: 14 } }).nudgeStreakRisk, 14); // new
  assert.equal(fromConfig({ nudge: { streak_risk: 9 } }).nudgeStreakRisk, 9); // legacy still read
});

test('toConfig writes the at-risk streak threshold as a number', () => {
  const c = toConfig({
    city: 'Makkah',
    country: 'Saudi Arabia',
    method: '4',
    timezone: 'Asia/Riyadh',
    reminders: {},
    nudgeTime: '21:30',
    nudgeEnabled: true,
    nudgeStreakRisk: 10,
  });
  assert.equal(c.habitica.streak_risk, 10);
  assert.equal(typeof c.habitica.streak_risk, 'number');
});

test('fromConfig reads ramadan (a customCardIds plugin, no schema) via the generic ext slice', () => {
  // ramadan has no config_schema — its card.js is the only thing that knows its
  // field defaults (45/0) — fromConfig just passes the raw saved object through.
  const on = fromConfig({}, {}, ['ramadan']);
  assert.deepEqual(on.ext.ramadan, {});
  const set = fromConfig({ ramadan: { enabled: false, suhoor_lead: 30, iftar_lead: 10 } }, {}, [
    'ramadan',
  ]);
  assert.deepEqual(set.ext.ramadan, { enabled: false, suhoor_lead: 30, iftar_lead: 10 });
});

test('toConfig writes ramadan back into config.ramadan via the generic ext round-trip', () => {
  const c = toConfig({
    city: 'Makkah',
    country: 'Saudi Arabia',
    method: '4',
    timezone: 'Asia/Riyadh',
    reminders: {},
    nudgeTime: '21:30',
    nudgeEnabled: true,
    ext: { ramadan: { enabled: false, suhoor_lead: 30, iftar_lead: 15 } },
  });
  assert.equal(c.ramadan.enabled, false);
  assert.equal(typeof c.ramadan.enabled, 'boolean');
  assert.equal(c.ramadan.suhoor_lead, 30);
  assert.equal(c.ramadan.iftar_lead, 15);
});

test('fromConfig hydrates schema-driven (ext) plugins: defaults ← saved config', () => {
  const schema = { dates: { defaults: { enabled: true, lead_days: 3, items: [] } } };
  const st = fromConfig(
    { dates: { lead_days: 7, items: [{ label: 'X', date: '01-01' }] } },
    schema,
  );
  assert.equal(st.ext.dates.enabled, true); // untouched default
  assert.equal(st.ext.dates.lead_days, 7); // saved override wins
  assert.deepEqual(st.ext.dates.items, [{ label: 'X', date: '01-01' }]);
});

test('toConfig writes ext plugins back into config[id], preserving base', () => {
  const c = toConfig(
    {
      city: 'M',
      country: 'S',
      method: '4',
      timezone: 'Z',
      reminders: {},
      nudgeTime: '21:30',
      nudgeEnabled: true,
      nudgeStreakRisk: 7,
      ext: { dates: { enabled: false, lead_days: 5, items: [] } },
    },
    { dates: { _keep: 1 } },
  );
  assert.equal(c.dates.enabled, false);
  assert.equal(c.dates.lead_days, 5);
  assert.equal(c.dates._keep, 1); // base key survives
});

test('no ext plugins → nothing extra written', () => {
  const st = fromConfig({});
  assert.deepEqual(st.ext, {});
  const c = toConfig({
    city: '',
    country: '',
    method: '1',
    timezone: '',
    reminders: {},
    nudgeTime: '21:30',
    nudgeEnabled: true,
    nudgeStreakRisk: 7,
  });
  assert.equal(c.dates, undefined);
});

test('validTime accepts HH:MM, rejects junk and out-of-range', () => {
  assert.equal(validTime('21:30'), true);
  assert.equal(validTime('9pm'), false);
  assert.equal(validTime('99:99'), false);
  assert.equal(validTime(''), false);
});

test('resolveState maps the four UI states', () => {
  assert.equal(resolveState('', false, null), 'empty');
  assert.equal(resolveState('Mak', true, null), 'typing'); // check pending
  assert.equal(resolveState('Makkah', false, 'Asia/Riyadh'), 'valid');
  assert.equal(resolveState('asdf', false, null), 'unknown');
});

test('COUNTRIES is a non-trivial list including Turkey', () => {
  assert.ok(Array.isArray(COUNTRIES) && COUNTRIES.length > 100);
  assert.ok(COUNTRIES.includes('Turkey'));
});

test('encodeContent is base64 of pretty JSON with a trailing newline', () => {
  const obj = { city: 'Makkah', nudge: { time: '21:30', enabled: true } };
  const b64 = encodeContent(obj);
  const text = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  assert.equal(text, `${JSON.stringify(obj, null, 2)}\n`); // clean, diff-friendly
  assert.deepEqual(JSON.parse(text), obj);
});

test('CITIES pairs each city with its country', () => {
  assert.ok(CITIES.length > 30);
  assert.deepEqual(
    CITIES.find(([c]) => c === 'Istanbul'),
    ['Istanbul', 'Turkey'],
  );
  assert.ok(CITIES.every(([c, co]) => c && co));
});

test('prayerWindows computes each window in minutes, wrapping midnight', () => {
  const t = {
    Fajr: '05:00',
    Sunrise: '06:30',
    Dhuhr: '12:00',
    Asr: '15:30',
    Maghrib: '17:30',
    Isha: '19:00',
    Midnight: '00:00',
  };
  const w = prayerWindows(t);
  assert.equal(w.Fajr, 90); // 05:00 -> 06:30
  assert.equal(w.Maghrib, 90); // 17:30 -> 19:00
  assert.equal(w.Isha, 300); // 19:00 -> 00:00 next day
});

test('maxOffset leaves a margin, rounds to 5, caps when unknown', () => {
  assert.equal(maxOffset(90), 80);
  assert.equal(maxOffset(300), 290);
  assert.equal(maxOffset(0), 120); // not resolved yet
});

test('parseWhitelist normalizes a comma string; blank means no filter', () => {
  assert.deepEqual(parseWhitelist('prayer, Quran'), ['prayer', 'quran']);
  assert.deepEqual(parseWhitelist('  deen  '), ['deen']);
  assert.equal(parseWhitelist(''), null);
  assert.equal(parseWhitelist('  ,  '), null);
  assert.equal(parseWhitelist(undefined), null);
});

test('quiet-mode filters round-trip through fromConfig/toConfig', () => {
  const file = {
    habitica: {
      time: '21:00',
      enabled: true,
      streak_risk: 40,
      notify_dailies: false,
      notify_todos: true,
      tag_whitelist: ['prayer', 'quran'],
    },
  };
  const s = fromConfig(file);
  assert.equal(s.nudgeDailies, false);
  assert.equal(s.nudgeHabits, true); // absent → default on
  assert.equal(s.nudgeTodos, true);
  assert.equal(s.nudgeWhitelist, 'prayer, quran'); // list binds as a comma string
  const back = toConfig(s, file);
  assert.equal(back.habitica.notify_dailies, false);
  assert.equal(back.habitica.notify_habits, true);
  assert.deepEqual(back.habitica.tag_whitelist, ['prayer', 'quran']);
});

test('an empty whitelist field saves as null — filtering off', () => {
  const s = fromConfig({ habitica: { tag_whitelist: null } });
  assert.equal(s.nudgeWhitelist, '');
  assert.equal(toConfig(s).habitica.tag_whitelist, null);
});

test('madhab defaults to hanafi and round-trips through fromConfig/toConfig', () => {
  assert.equal(fromConfig({}).madhab, 'hanafi'); // absent → default
  const file = { prayer: { madhab: 'standard', reminders: { Fajr: { after_start: 5 } } } };
  const s = fromConfig(file);
  assert.equal(s.madhab, 'standard');
  assert.equal(toConfig(s, file).prayer.madhab, 'standard');
});

test('morning + weekly schedules round-trip; opt-in means only explicit true is on', () => {
  // Absent sections → defaults: both off, sane times.
  const d = fromConfig({});
  assert.equal(d.morningEnabled, false);
  assert.equal(d.morningTime, '06:00');
  assert.equal(d.weeklyEnabled, false);
  assert.equal(d.weeklyDay, 'Sunday');
  assert.equal(d.weeklyTime, '19:00');
  // A configured file round-trips exactly.
  const file = {
    habitica: {
      morning: { enabled: true, time: '05:30' },
      weekly: { enabled: true, day: 'Friday', time: '20:00' },
    },
  };
  const s = fromConfig(file);
  assert.equal(s.morningEnabled, true);
  assert.equal(s.morningTime, '05:30');
  assert.equal(s.weeklyDay, 'Friday');
  const back = toConfig(s, file);
  assert.deepEqual(back.habitica.morning, { enabled: true, time: '05:30' });
  assert.deepEqual(back.habitica.weekly, { enabled: true, day: 'Friday', time: '20:00' });
});

test('decodeContent inverts encodeContent, unicode included', () => {
  const obj = { habitica: { tag_whitelist: ['دين', 'quran'] }, note: 'nüdge ✓' };
  assert.deepEqual(JSON.parse(decodeContent(encodeContent(obj))), obj);
  // GitHub wraps base64 with newlines — they must be tolerated
  const wrapped = encodeContent(obj).replace(/(.{40})/g, '$1\n');
  assert.deepEqual(JSON.parse(decodeContent(wrapped)), obj);
});

test('isStale: only a long-hidden tab must drop its pending edits', () => {
  assert.equal(isStale(0), false);
  assert.equal(isStale(5 * 60 * 1000 - 1), false); // just under the limit → still fresh
  assert.equal(isStale(5 * 60 * 1000), true); // at the limit → stale
  assert.equal(isStale(86_400_000), true); // the day-old tab that caused the incident
  assert.equal(isStale(1000, 500), true); // custom limit respected
});

test('fmtClock renders Aladhan 24h strings as 12h with AM/PM', () => {
  assert.equal(fmtClock('05:08'), '5:08 AM');
  assert.equal(fmtClock('00:00'), '12:00 AM');
  assert.equal(fmtClock('12:00'), '12:00 PM');
  assert.equal(fmtClock('18:02 (+05)'), '6:02 PM'); // Aladhan sometimes appends a tz offset
});

test('minutesUntil wraps to tomorrow once that time of day has passed', () => {
  const now = new Date(2026, 0, 1, 14, 0); // 2:00 PM
  assert.equal(minutesUntil('14:30', now), 30);
  assert.equal(minutesUntil('14:00', now), 0);
  assert.equal(minutesUntil('13:00', now), 23 * 60); // passed today → tomorrow
});

test('fmtCountdown formats hours+minutes, bare minutes, or now', () => {
  assert.equal(fmtCountdown(72), 'in 1h 12m');
  assert.equal(fmtCountdown(42), 'in 42m');
  assert.equal(fmtCountdown(0), 'now');
  assert.equal(fmtCountdown(-5), 'now'); // never a negative countdown
});

test('nextPrayer picks the soonest start time across all five', () => {
  const now = new Date(2026, 0, 1, 13, 0); // 1:00 PM
  const timings = { Fajr: '05:00', Dhuhr: '12:00', Asr: '15:30', Maghrib: '18:00', Isha: '19:30' };
  assert.deepEqual(nextPrayer(timings, now), { prayer: 'Asr', mins: 150, time: '15:30' });
});

test('nextPrayer wraps to tomorrow’s Fajr once every prayer today has passed', () => {
  const now = new Date(2026, 0, 1, 23, 0); // 11:00 PM
  const timings = { Fajr: '05:00', Dhuhr: '12:00', Asr: '15:30', Maghrib: '18:00', Isha: '19:30' };
  assert.deepEqual(nextPrayer(timings, now), { prayer: 'Fajr', mins: 6 * 60, time: '05:00' });
});

test('nextPrayer returns null for missing or malformed timings', () => {
  assert.equal(nextPrayer({}, new Date()), null);
  assert.equal(nextPrayer(null, new Date()), null);
});
