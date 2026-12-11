// Browser tests for the config page (docs/index.html) — the DOM/network layer the
// pure-logic tests in docs/ can't reach. Real page, headless Chromium, stubbed
// GitHub + Aladhan backend (see helpers.mjs). Each test is: stub → open → act like a
// user → assert on what the page rendered and what it sent.
//
// Every test here pins a regression that previously shipped: values not painting,
// a toggle reverting on save, rows wrong on first paint, and the stale-writer
// clobber that silenced the 06:00 morning brief.

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { chromium } from 'playwright';
import { fixtureConfig, openPage, serveDocs, stubBackend } from './helpers.mjs';

let browser;
let server;
let context;
let page;

before(async () => {
  browser = await chromium.launch();
  server = await serveDocs();
});
after(async () => {
  await browser.close();
  await server.close();
});
beforeEach(async () => {
  if (context) await context.close();
  context = await browser.newContext();
  page = await context.newPage();
});

const toggleOn = (id) =>
  page.evaluate((i) => !document.getElementById(i).classList.contains('off'), id);
const rowVisible = (id) =>
  page.evaluate((i) => document.getElementById(i).style.display !== 'none', id);
const value = (id) => page.evaluate((i) => document.getElementById(i).value, id);
const text = (id) => page.evaluate((i) => document.getElementById(i).textContent, id);
// Only the active tab's .panel is visible — Playwright's click/fill/selectOption
// require a real, visible target, so any test touching Nudge/Ramadan/Dates content
// must switch there first. (Reads via the evaluate-based helpers above don't care —
// they work on hidden elements too, so most assertion-only tests need no change.)
const goToTab = (name) => page.click(`#tab-${name}`);

test('loading paints every habitica control from config.json', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);

  assert.equal(await value('nudgeTime'), '22:30');
  assert.equal(await text('streakVal'), '21');
  assert.equal(await toggleOn('nudgeEnabled'), true);
  assert.equal(await toggleOn('nudgeDailies'), true);
  assert.equal(await toggleOn('nudgeHabits'), false); // fixture switches habits off
  assert.equal(await toggleOn('nudgeTodos'), true);
  assert.equal(await value('nudgeWhitelist'), 'deen');
  assert.equal(await toggleOn('morningEnabled'), true);
  assert.equal(await rowVisible('morningTimeRow'), true); // morning on → picker shown
  assert.equal(await value('morningTime'), '06:00');
  assert.equal(await toggleOn('weeklyEnabled'), false);
  assert.equal(await rowVisible('weeklyDayRow'), false); // weekly off → pickers hidden
  assert.equal(await rowVisible('weeklyTimeRow'), false);
  assert.equal(await value('madhab'), 'standard'); // fixture's non-default value painted
});

test('each prayer row shows its real clock time once Aladhan resolves', async () => {
  await stubBackend(page); // its Aladhan stub returns Fajr 05:00 … Isha 19:00
  await openPage(page, server.origin);

  assert.equal(await text('ptime-Fajr'), '5:00 AM');
  assert.equal(await text('ptime-Zohar'), '12:00 PM'); // Zohar's Aladhan field is Dhuhr
  assert.equal(await text('ptime-Asr'), '3:00 PM');
  assert.equal(await text('ptime-Maghrib'), '5:30 PM');
  assert.equal(await text('ptime-Isha'), '7:00 PM');
});

test('the hero next-prayer countdown appears once real timings load, with sane values', async () => {
  await stubBackend(page);
  // The markup starts `hidden` (see index.html) — nothing paints it until real
  // Aladhan data arrives, so there is no "fake number" state to assert against here.
  await openPage(page, server.origin);
  assert.equal(await page.evaluate(() => document.getElementById('heroNext').hidden), false);
  const name = await text('heroNextName');
  const time = await text('heroNextTime');
  const count = await text('heroNextCount');
  assert.ok(['Fajr', 'Zohar', 'Asr', 'Maghrib', 'Isha'].includes(name), `got ${name}`);
  assert.match(time, /^\d{1,2}:\d{2} (AM|PM)$/);
  assert.match(count, /^(now|in (\d+h )?\d+m)$/);
});

test('the streak badge stays hidden with no HABITICA_STREAK_SUMMARY Variable set', async () => {
  // stubBackend's GET .../actions/variables/:name returns {value:''} for any name —
  // an empty value must never paint a fake "0 DAY STREAK".
  await stubBackend(page);
  await openPage(page, server.origin);
  assert.equal(await page.evaluate(() => document.getElementById('heroStreak').hidden), true);
});

test('the consistency card stays hidden with no HABITICA_ATTENDANCE_SUMMARY Variable set', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  assert.equal(await page.evaluate(() => document.getElementById('consistencyCard').hidden), true);
});

test('the consistency card paints real numbers once HABITICA_ATTENDANCE_SUMMARY loads', async () => {
  const summary = {
    percentage: 71,
    attended: 25,
    total: 35,
    days: [
      { weekday: 'M', count: 5, of: 5 },
      { weekday: 'T', count: 4, of: 5 },
      { weekday: 'W', count: 5, of: 5 },
      { weekday: 'T', count: 0, of: 5 },
      { weekday: 'F', count: 5, of: 5 },
      { weekday: 'S', count: 5, of: 5 },
      { weekday: 'S', count: 1, of: 5 },
    ],
  };
  await stubBackend(page, { variables: { HABITICA_ATTENDANCE_SUMMARY: JSON.stringify(summary) } });
  await openPage(page, server.origin);
  // loadAttendance() is fire-and-forget (see page.js), so "loaded" status alone
  // doesn't guarantee it resolved yet — wait for the card itself to unhide.
  await page.waitForFunction(() => document.getElementById('consistencyCard').hidden === false);
  assert.equal(await text('consPct'), '71%');
  assert.equal(await text('consAtt'), '25/35');
  const dots = await page.evaluate(() =>
    [...document.querySelectorAll('#consWeek .day-dot .dlabel')].map((e) => e.textContent),
  );
  assert.deepEqual(dots, ['M', 'T', 'W', 'T', 'F', 'S', 'S']);

  const fills = await page.evaluate(() =>
    [...document.querySelectorAll('#consWeek .dmark')].map((e) => e.style.background),
  );
  assert.match(fills[0], /conic-gradient/); // Monday, 5/5 — fully attended
  assert.match(fills[1], /conic-gradient/); // Tuesday, 4/5 — partial fill, not a number
  assert.equal(fills[3], 'var(--card2)'); // Thursday, 0/5 — muted, no gradient at all
});

test('the tab bar shows exactly one panel at a time, Prayers by default', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  // gym is an ownTab custom card, injected asynchronously — wait for it so the
  // panel list below is deterministic rather than racing the injection.
  await page.waitForSelector('#tab-gym', { timeout: 10_000 });

  const panelState = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.panel')].map((p) => [p.id, p.classList.contains('active')]),
    );
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);

  assert.deepEqual(await panelState(), [
    ['panel-prayers', true],
    ['panel-nudge', false],
    ['panel-gym', false],
    ['panel-ramadan', false],
    ['panel-dates', false],
  ]);
  assert.equal(await activeTabId(), 'tab-prayers');

  for (const name of ['nudge', 'gym', 'ramadan', 'dates', 'prayers']) {
    await goToTab(name);
    const state = await panelState();
    assert.equal(state.filter(([, active]) => active).length, 1, 'exactly one panel active');
    assert.equal(state.find(([id]) => id === `panel-${name}`)[1], true);
    assert.equal(await activeTabId(), `tab-${name}`);
  }
});

// Dispatches a synthetic touch swipe on .wrap — avoids needing Playwright's
// hasTouch context flag, since the handler only ever reads touches[0]/
// changedTouches[0].clientX/clientY, which a plain Event can carry too.
const swipe = (dx) =>
  page.evaluate((dx) => {
    const wrap = document.querySelector('.wrap');
    const start = new Event('touchstart');
    start.touches = [{ clientX: 200, clientY: 300 }];
    wrap.dispatchEvent(start);
    const end = new Event('touchend');
    end.changedTouches = [{ clientX: 200 + dx, clientY: 300 }];
    wrap.dispatchEvent(end);
  }, dx);

test('swiping left/right on the content moves to the next/previous tab', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-gym', { timeout: 10_000 });
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);

  assert.equal(await activeTabId(), 'tab-prayers');
  await swipe(-100); // swipe left → next tab
  assert.equal(await activeTabId(), 'tab-nudge');
  await swipe(-100);
  assert.equal(await activeTabId(), 'tab-gym');
  await swipe(100); // swipe right → previous tab
  assert.equal(await activeTabId(), 'tab-nudge');
  await swipe(-30); // under the 60px threshold — must not move
  assert.equal(await activeTabId(), 'tab-nudge');
});

// A real drag: touchstart, one or more touchmove events with real motion, then
// touchend — unlike swipe() above, this exercises the live finger-follow path,
// not the instant-switch fallback (which only ever sees a start and an end).
const dragTouch = (steps) =>
  page.evaluate((steps) => {
    const wrap = document.querySelector('.wrap');
    const fire = (type, x, y, extra) => {
      const ev = new Event(type, { cancelable: true });
      ev[extra] = [{ clientX: x, clientY: y }];
      wrap.dispatchEvent(ev);
    };
    fire('touchstart', 200, 300, 'touches');
    for (const [x, y] of steps.slice(0, -1)) fire('touchmove', x, y, 'touches');
    const [lastX, lastY] = steps[steps.length - 1];
    fire('touchmove', lastX, lastY, 'touches');
    fire('touchend', lastX, lastY, 'changedTouches');
  }, steps);

test('dragging past the threshold slides the next panel fully into place', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);
  const dragClasses = () =>
    page.evaluate(() => [
      document.getElementById('panels').classList.contains('dragging'),
      document.getElementById('panel-prayers').className,
      document.getElementById('panel-nudge').className,
    ]);

  await page.evaluate(() => {
    // Pause mid-gesture by only firing touchstart + one touchmove, inspect, then continue —
    // dragTouch() fires the whole sequence in one go, so do the first leg here directly.
    const wrap = document.querySelector('.wrap');
    const start = new Event('touchstart');
    start.touches = [{ clientX: 200, clientY: 300 }];
    wrap.dispatchEvent(start);
    const move = new Event('touchmove', { cancelable: true });
    move.touches = [{ clientX: 150, clientY: 300 }]; // dx=-50: horizontal, confirms a drag
    wrap.dispatchEvent(move);
  });
  await page.evaluate(() => new Promise(requestAnimationFrame)); // the transform write is batched to the next frame

  const [dragging, fromClass, toClass] = await dragClasses();
  assert.equal(dragging, true, 'the live drag started');
  assert.match(fromClass, /\bdrag-from\b/);
  assert.match(toClass, /\bdrag-to\b/);
  const fromTransform = await page.evaluate(
    () => document.getElementById('panel-prayers').style.transform,
  );
  assert.equal(fromTransform, 'translateX(-50px)', 'the panel is following the finger 1:1');

  // Release past the 60px threshold (now at dx=-100) — should commit to the next tab.
  await page.evaluate(() => {
    const wrap = document.querySelector('.wrap');
    const move = new Event('touchmove', { cancelable: true });
    move.touches = [{ clientX: 100, clientY: 300 }];
    wrap.dispatchEvent(move);
    const end = new Event('touchend');
    end.changedTouches = [{ clientX: 100, clientY: 300 }];
    wrap.dispatchEvent(end);
  });

  // Caught a real bug here: on commit the outgoing panel must keep exiting the
  // same way it was already moving (swiped left the whole time, so it should
  // finish at -100%) — not reverse and snap to the opposite corner (+100%).
  const exitTransform = await page.evaluate(
    () => document.getElementById('panel-prayers').style.transform,
  );
  assert.equal(
    exitTransform,
    'translateX(-100%)',
    'the outgoing panel keeps exiting left, not reversing to the right',
  );

  await page.waitForFunction(
    () => !document.getElementById('panels').classList.contains('dragging'),
    null,
    { timeout: 2_000 },
  );

  assert.equal(await activeTabId(), 'tab-nudge', 'committed to the next tab');
  const [, fromAfter, toAfter] = await dragClasses();
  assert.doesNotMatch(fromAfter, /drag-(from|to)/, 'drag classes cleaned up');
  assert.doesNotMatch(toAfter, /drag-(from|to)/, 'drag classes cleaned up');
});

test('mid-drag, the container is sized to whichever panel is taller, so neither one clips', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);

  // Ground truth: each panel's own natural height under the exact layout the
  // drag code measures it in (position:absolute;width:100%) — static flow
  // gives a slightly different number here due to margin collapsing with
  // the next sibling, which would make this comparison an apples-to-oranges one.
  const heightOf = (id) =>
    page.evaluate((id) => {
      const el = document.getElementById(id);
      const prev = {
        display: el.style.display,
        position: el.style.position,
        width: el.style.width,
      };
      el.style.display = 'block';
      el.style.position = 'absolute';
      el.style.width = '100%';
      const h = el.getBoundingClientRect().height;
      el.style.display = prev.display;
      el.style.position = prev.position;
      el.style.width = prev.width;
      return h;
    }, id);
  const prayersH = await heightOf('panel-prayers');
  const nudgeH = await heightOf('panel-nudge');
  assert.notEqual(prayersH, nudgeH, 'the fixture should give these two panels different heights');

  await page.evaluate(() => {
    const wrap = document.querySelector('.wrap');
    const start = new Event('touchstart');
    start.touches = [{ clientX: 200, clientY: 300 }];
    wrap.dispatchEvent(start);
    const move = new Event('touchmove', { cancelable: true });
    move.touches = [{ clientX: 150, clientY: 300 }]; // dx=-50: horizontal, confirms a drag toward Nudge
    wrap.dispatchEvent(move);
  });

  const containerH = await page.evaluate(
    () => document.getElementById('panels').getBoundingClientRect().height,
  );
  assert.equal(
    containerH,
    Math.max(prayersH, nudgeH),
    'the frozen height covers the taller of the two panels involved in the drag',
  );
});

test('releasing a drag under the threshold snaps back to the original tab', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);

  await dragTouch([
    [170, 300], // dx=-30: confirms a drag, under the 60px commit threshold
  ]);
  await page.waitForFunction(
    () => !document.getElementById('panels').classList.contains('dragging'),
    null,
    { timeout: 2_000 },
  );

  assert.equal(await activeTabId(), 'tab-prayers', 'snapped back — never committed');
  const style = await page.evaluate(() => document.getElementById('panel-prayers').style.transform);
  assert.equal(style, '', 'no leftover inline transform after snapping back');
});

test('the active tab survives a reload instead of resetting to Prayers', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);

  await goToTab('dates');
  assert.equal(await activeTabId(), 'tab-dates');

  await page.reload();
  await page.waitForFunction(() => document.getElementById('tabbar') !== null);
  assert.equal(
    await activeTabId(),
    'tab-dates',
    'restored from localStorage, not reset to Prayers',
  );
});

test('changing the madhab saves it under prayer.madhab', async () => {
  const { puts } = await stubBackend(page); // fixture defaults to 'standard'
  await openPage(page, server.origin);

  await page.selectOption('#madhab', 'hanafi');
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.equal(puts.at(-1).config.prayer.madhab, 'hanafi');
  assert.equal(await value('madhab'), 'hanafi'); // did not revert
});

test('a filter toggle saves once and does not revert', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await goToTab('nudge');

  await page.click('#nudgeDailies'); // user switches dailies off
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.equal(puts.length, 1, 'exactly one save');
  assert.equal(puts[0].config.habitica.notify_dailies, false, 'the change was persisted');
  assert.equal(puts[0].config.habitica.notify_habits, false, 'untouched settings preserved');
  assert.equal(await toggleOn('nudgeDailies'), false, 'the toggle did not revert');
});

test('morning and weekly pickers appear only while their nudge is on', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  await goToTab('nudge');

  await page.click('#morningEnabled'); // on → off
  assert.equal(await rowVisible('morningTimeRow'), false);
  await page.click('#weeklyEnabled'); // off → on
  assert.equal(await rowVisible('weeklyDayRow'), true);
  assert.equal(await rowVisible('weeklyTimeRow'), true);
  assert.equal(await value('weeklyDay'), 'Sunday');
  assert.equal(await value('weeklyTime'), '19:00');
});

test('each send button dispatches its workflow with the right kind', async () => {
  const { dispatches } = await stubBackend(page);
  await openPage(page, server.origin);

  await goToTab('nudge');
  for (const id of ['sendEvening', 'sendMorning', 'sendWeekly']) {
    await page.click(`#${id}`);
    await page.waitForFunction((btn) => !document.getElementById(btn).disabled, id, {
      timeout: 5_000,
    });
  }
  await goToTab('ramadan');
  await page.click('#ramTest');
  await page.waitForFunction(() => !document.getElementById('ramTest').disabled, null, {
    timeout: 5_000,
  });

  assert.deepEqual(
    dispatches.map((d) => [d.workflow, d.body.inputs?.kind]),
    [
      ['notify.yml', 'evening'],
      ['notify.yml', 'morning'],
      ['notify.yml', 'weekly'],
      ['ramadan.yml', undefined], // the ramadan test passes no inputs
    ],
  );
  for (const d of dispatches) assert.equal(d.body.ref, 'main');
});

test('a concurrent writer causes a visible merge, not a silent clobber', async () => {
  // The 06:00-morning-brief incident: user enables a toggle while another device
  // saved meanwhile. Expect: first PUT with the loaded sha → 409 → toast → retry on
  // the fresh sha → the user's edit survives.
  const config = fixtureConfig();
  config.habitica.morning.enabled = false; // user is about to enable it
  const { puts } = await stubBackend(page, { config, conflict: true });
  await openPage(page, server.origin);
  await goToTab('nudge');

  const sawToast = page.waitForFunction(
    () => document.getElementById('toast').textContent.includes('changed on another device'),
    null,
    { timeout: 10_000 },
  );
  await page.click('#morningEnabled');
  await sawToast;
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.equal(puts.length, 2, 'first attempt conflicted, second succeeded');
  assert.equal(puts[0].sha, 'sha1', 'first PUT used the sha the form was loaded from');
  assert.equal(puts[1].sha, 'sha2', 'retry rebased onto the fresh sha');
  assert.equal(puts[1].config.habitica.morning.enabled, true, 'the edit survived the merge');
  assert.equal(await toggleOn('morningEnabled'), true, 'the toggle did not revert');
});

test('whitelist text, evening time, and streak stepper all persist', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await goToTab('nudge');

  await page.fill('#nudgeWhitelist', 'deen, quran');
  await page.selectOption('#nudgeTime', '22:00');
  await page.click('#streakStepper button[data-step="1"]'); // 21 → 22
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  const h = puts.at(-1).config.habitica;
  assert.deepEqual(h.tag_whitelist, ['deen', 'quran'], 'comma text saved as a parsed list');
  assert.equal(h.time, '22:00');
  assert.equal(h.streak_risk, 22);
});

test('morning time picker persists into the morning section', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await goToTab('nudge');

  await page.selectOption('#morningTime', '05:30');
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.deepEqual(puts.at(-1).config.habitica.morning, { enabled: true, time: '05:30' });
});

test('a prayer offset stepper and the before/after flip save under prayer.reminders', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);

  const fajr = '#prayers .prow[data-prayer="Fajr"]';
  await page.click(`${fajr} button[data-step="5"]`); // 30 → 35 min
  await page.click(`${fajr} .mode`); // before the end → after the start
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.deepEqual(puts.at(-1).config.prayer.reminders.Fajr, { after_start: 35 });
});

test('the settings sheet saves a token and reloads config with it', async () => {
  await stubBackend(page);
  // No token this time: the page must load read-only and prompt for connection.
  await page.addInitScript(() => localStorage.removeItem('noterpiper_token'));
  await page.goto(`${server.origin}/index.html`);
  await page.waitForFunction(
    () => document.getElementById('status').textContent.startsWith('loaded'),
    null,
    { timeout: 10_000 },
  );
  assert.match(await text('status'), /connect/, 'read-only load asks to connect');

  await page.click('#gear');
  await page.waitForSelector('#settingsSheet.open', { timeout: 5_000 });
  await page.evaluate(() => {
    document.getElementById('connect').open = true;
  }); // expand the Connect section
  await page.fill('#token', 'tok-from-sheet');
  await page.click('#saveToken');
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'loaded ✓',
    null,
    { timeout: 10_000 },
  );

  assert.equal(
    await page.evaluate(() => localStorage.getItem('noterpiper_token')),
    'tok-from-sheet',
  );
  assert.equal(await value('token'), '', 'the token input is cleared after saving');
});

// Drive a hide→(minutes pass)→show cycle with a controlled clock, so the page's
// visibilitychange stale-tab guard sees exactly `hiddenMinutes` of elapsed time.
// (Browsers freeze a background tab's timers and fire them on wake — the guard drops
// a stale pending edit instead of letting it clobber newer saves; see isStale().)
const hideFor = (minutes) =>
  page.evaluate((mins) => {
    const realNow = Date.now;
    const base = realNow();
    Date.now = () => base; // freeze at hide time → hiddenAt = base
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = () => base + mins * 60 * 1000; // wake `mins` later
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = realNow;
  }, minutes);

test('a long-hidden tab drops its pending edit and reloads instead of clobbering', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await goToTab('nudge');
  assert.equal(await toggleOn('nudgeHabits'), false, 'fixture baseline: habits off');

  await page.click('#nudgeHabits'); // user edits → autosave scheduled (1200ms debounce)
  assert.equal(await toggleOn('nudgeHabits'), true);

  await hideFor(6); // longer than the 5-min staleness limit → guard reloads

  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'loaded ✓',
    null,
    { timeout: 10_000 },
  );
  assert.equal(puts.length, 0, 'the stale pending edit was never saved');
  assert.equal(await toggleOn('nudgeHabits'), false, 'edit dropped; server state repainted');
});

test('a briefly hidden tab keeps its pending edit and saves normally', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await goToTab('nudge');

  await page.click('#nudgeHabits'); // edit → autosave scheduled
  await hideFor(2); // under the limit → guard must NOT interfere

  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );
  assert.equal(puts.length, 1, 'the edit survived a brief hide and saved');
  assert.equal(puts[0].config.habitica.notify_habits, true);
  assert.equal(await toggleOn('nudgeHabits'), true);
});

test('a custom-domain fork overrides the target repo via the meta tag', async () => {
  // Serve the page as a fork on a custom domain would: the override meta tag filled in.
  await page.route(`${server.origin}/index.html`, async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace(
      '<meta name="noterpiper-repo" content="">',
      '<meta name="noterpiper-repo" content="acme/forked">',
    );
    await route.fulfill({ response: res, body: html });
  });
  const hit = [];
  await page.route('https://api.github.com/**', (r) => {
    hit.push(new URL(r.request().url()).pathname);
    return r.fulfill({
      json: { sha: 's', content: Buffer.from('{}').toString('base64'), value: '' },
    });
  });
  await page.route('https://api.aladhan.com/**', (r) =>
    r.fulfill({ json: { data: { meta: { timezone: 'UTC' }, timings: {} } } }),
  );
  await page.route('**/sw.js', (r) => r.abort());

  await page.goto(`${server.origin}/index.html`);
  await page.waitForFunction(
    () => document.getElementById('status').textContent.startsWith('loaded'),
    null,
    { timeout: 10_000 },
  );
  assert.ok(
    hit.some((p) => p.startsWith('/repos/acme/forked/')),
    `API calls should target the overridden repo, saw: ${hit[0]}`,
  );
});

test('a plugin-supplied custom card (gym) mounts, renders, and its edits persist', async () => {
  // Proves the custom-card extension point end to end: docs/custom_cards.json +
  // docs/cards/gym.js are the real, committed files (serveDocs() serves the real
  // docs/ dir) — no mocking of the loader mechanism itself. gym uses ownTab, so it
  // gets a real injected tab/panel, not a card in the shared extras area.
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-gym', { timeout: 10_000 });
  await goToTab('gym');

  const gymCard = page.locator('#panel-gym .card');
  const gymToggle = gymCard.locator('.toggle');
  const gymTime = gymCard.locator('input[type=time]');
  await gymToggle.waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(
    await page.evaluate((el) => el.classList.contains('off'), await gymToggle.elementHandle()),
    true,
    'gym starts off (its default)',
  );

  await gymToggle.click();
  await gymTime.fill('19:30');
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.deepEqual(puts.at(-1).config.gym, { enabled: true, time: '19:30' });
});

test('a custom card repaints a previously-saved value instead of its fallback', async () => {
  // fromConfig() only rehydrates state.ext for schema-driven plugins unless told about
  // custom-card ids too — this pins that wiring (page.js passes customCardOrder).
  // Without it, a custom card's saved value would revert to its default on every load/repaint.
  const config = { ...fixtureConfig(), gym: { enabled: true, time: '07:15' } };
  await stubBackend(page, { config });
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-gym', { timeout: 10_000 });
  await goToTab('gym');

  const gymCard = page.locator('#panel-gym .card');
  const gymToggle = gymCard.locator('.toggle');
  await gymToggle.waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(
    await page.evaluate((el) => el.classList.contains('off'), await gymToggle.elementHandle()),
    false,
    'gym paints as on from the saved config',
  );
  assert.equal(await gymCard.locator('input[type=time]').inputValue(), '07:15');
});

test('ramadan (migrated onto a dedicated ownTab card) edits persist under config.ramadan', async () => {
  // Proves the migration off the hand-wired panel: toggling + stepping now flow through
  // ctx.getConfig/setConfig (state.ext.ramadan), and toConfig()'s generic ext loop must
  // still land them at the same config.ramadan.{enabled,suhoor_lead,iftar_lead} shape
  // the Python RamadanSource reads — not some new nested shape under `ext`.
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-ramadan', { timeout: 10_000 });
  await goToTab('ramadan');

  const card = page.locator('#panel-ramadan .card');
  const toggle = card.locator('.toggle');
  await toggle.waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(
    await page.evaluate((el) => el.classList.contains('off'), await toggle.elementHandle()),
    false,
    'ramadan starts on (fixtureConfig default)',
  );
  const [suhoorStepper, iftarStepper] = await card.locator('.stepper').all();
  await suhoorStepper.locator('button[data-step="5"]').click();
  await iftarStepper.locator('button[data-step="5"]').click();
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.deepEqual(puts.at(-1).config.ramadan, {
    enabled: true,
    suhoor_lead: 50,
    iftar_lead: 5,
  });
});

test('the ramadan hint reflects whether Ramadan is active now, once the location resolves', async () => {
  // updateRamHint() targets the dynamically-injected card's .ram-hint element — pins
  // that it still finds it after the ownTab migration (was a static #ramHint id before).
  const config = { ...fixtureConfig(), city: 'Makkah', country: 'Saudi Arabia' };
  await stubBackend(page, { config });
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-ramadan', { timeout: 10_000 });
  await goToTab('ramadan');
  await page.waitForFunction(
    () =>
      document.querySelector('#panel-ramadan .ram-hint')?.textContent !==
      'reminders — only during Ramadan',
    null,
    { timeout: 10_000 },
  );
});
