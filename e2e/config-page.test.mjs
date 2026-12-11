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

const value = (id) => page.evaluate((i) => document.getElementById(i).value, id);
const text = (id) => page.evaluate((i) => document.getElementById(i).textContent, id);
// Only the active tab's .panel is visible — Playwright's click/fill/selectOption
// require a real, visible target, so any test touching Habitica/Ramadan/Dates content
// must switch there first. (Reads via the evaluate-based helpers above don't care —
// they work on hidden elements too, so most assertion-only tests need no change.)
const goToTab = (name) => page.click(`#tab-${name}`);

// habitica is a custom ownTab card (no static ids) — these read/toggle its controls
// by class, scoped to the card's own locator, same idea as the global id-based
// helpers above but for dynamically-mounted markup.
const cardToggleOn = (card, sel) =>
  card.locator(sel).evaluate((el) => !el.classList.contains('off'));
const cardRowVisible = (card, sel) =>
  card.locator(sel).evaluate((el) => el.style.display !== 'none');
const cardValue = (card, sel) => card.locator(sel).inputValue();
const cardText = (card, sel) => card.locator(sel).textContent();

test('loading paints every habitica control from config.json', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  assert.equal(await cardValue(card, '.h-time'), '22:30');
  assert.equal(await cardText(card, '.h-streak .n'), '21');
  assert.equal(await cardToggleOn(card, '.h-enabled'), true);
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_dailies"]'), true);
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_habits"]'), false); // fixture switches habits off
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_todos"]'), true);
  assert.equal(await cardValue(card, '.h-whitelist'), 'deen');
  assert.equal(await cardToggleOn(card, '.h-morning-enabled'), true);
  assert.equal(await cardRowVisible(card, '.h-morning-row'), true); // morning on → picker shown
  assert.equal(await cardValue(card, '.h-morning-time'), '06:00');
  assert.equal(await cardToggleOn(card, '.h-weekly-enabled'), false);
  assert.equal(await cardRowVisible(card, '.h-weekly-day-row'), false); // weekly off → pickers hidden
  assert.equal(await cardRowVisible(card, '.h-weekly-time-row'), false);
  assert.equal(await value('madhab'), 'standard'); // fixture's non-default value painted
});

test('with no habitica key in config, every control paints its documented default', async () => {
  const config = fixtureConfig();
  delete config.habitica;
  await stubBackend(page, { config });
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  assert.equal(await cardValue(card, '.h-time'), '21:30');
  assert.equal(await cardToggleOn(card, '.h-enabled'), true);
  assert.equal(await cardText(card, '.h-streak .n'), '7');
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_dailies"]'), true);
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_habits"]'), true);
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_todos"]'), true);
  assert.equal(await cardValue(card, '.h-whitelist'), '');
  assert.equal(await cardToggleOn(card, '.h-morning-enabled'), false);
  assert.equal(await cardValue(card, '.h-morning-time'), '06:00');
  assert.equal(await cardToggleOn(card, '.h-weekly-enabled'), false);
  assert.equal(await cardValue(card, '.h-weekly-day'), 'Sunday');
  assert.equal(await cardValue(card, '.h-weekly-time'), '19:00');
});

test('tag_whitelist saved as a comma string (not a list) still paints and renders the card', async () => {
  // The Python plugin accepts tag_whitelist as either a list or a comma-separated
  // string (see src/noterpiper/plugins/habitica/__init__.py's _parse_whitelist). A
  // naive `.join(', ')` on a string crashes mount() — and mountCustomCard's catch
  // then wipes the panel, leaving the whole habitica tab blank. Pin that it renders.
  const config = fixtureConfig();
  config.habitica.tag_whitelist = 'deen, quran';
  await stubBackend(page, { config });
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  assert.equal(await cardValue(card, '.h-whitelist'), 'deen, quran');
  // The rest of the card still mounted — proof the crash didn't blank the panel.
  assert.equal(await cardValue(card, '.h-time'), '22:30');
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
  // habitica and ramadan are ownTab custom cards, injected asynchronously — wait for
  // them so the panel list below is deterministic rather than racing the injection.
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });

  const panelState = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.panel')].map((p) => [p.id, p.classList.contains('active')]),
    );
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);

  assert.deepEqual(await panelState(), [
    ['panel-prayers', true],
    ['panel-habitica', false],
    ['panel-ramadan', false],
    ['panel-dates', false],
  ]);
  assert.equal(await activeTabId(), 'tab-prayers');

  for (const name of ['habitica', 'ramadan', 'dates', 'prayers']) {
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
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);

  assert.equal(await activeTabId(), 'tab-prayers');
  await swipe(-100); // swipe left → next tab
  assert.equal(await activeTabId(), 'tab-habitica');
  await swipe(-100);
  assert.equal(await activeTabId(), 'tab-ramadan');
  await swipe(100); // swipe right → previous tab
  assert.equal(await activeTabId(), 'tab-habitica');
  await swipe(-30); // under the 60px threshold — must not move
  assert.equal(await activeTabId(), 'tab-habitica');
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
  // habitica is an ownTab custom card, injected asynchronously — wait for it so the
  // drag below has a real panel-habitica to land on.
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  const activeTabId = () => page.evaluate(() => document.querySelector('.tab.active')?.id);
  const dragClasses = () =>
    page.evaluate(() => [
      document.getElementById('panels').classList.contains('dragging'),
      document.getElementById('panel-prayers').className,
      document.getElementById('panel-habitica').className,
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

  assert.equal(await activeTabId(), 'tab-habitica', 'committed to the next tab');
  const [, fromAfter, toAfter] = await dragClasses();
  assert.doesNotMatch(fromAfter, /drag-(from|to)/, 'drag classes cleaned up');
  assert.doesNotMatch(toAfter, /drag-(from|to)/, 'drag classes cleaned up');
});

test('mid-drag, the container is sized to whichever panel is taller, so neither one clips', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  // habitica is an ownTab custom card, injected asynchronously — wait for it so
  // panel-habitica exists before its height is measured below.
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });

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
  const habiticaH = await heightOf('panel-habitica');
  assert.notEqual(
    prayersH,
    habiticaH,
    'the fixture should give these two panels different heights',
  );

  await page.evaluate(() => {
    const wrap = document.querySelector('.wrap');
    const start = new Event('touchstart');
    start.touches = [{ clientX: 200, clientY: 300 }];
    wrap.dispatchEvent(start);
    const move = new Event('touchmove', { cancelable: true });
    move.touches = [{ clientX: 150, clientY: 300 }]; // dx=-50: horizontal, confirms a drag toward Habitica
    wrap.dispatchEvent(move);
  });

  const containerH = await page.evaluate(
    () => document.getElementById('panels').getBoundingClientRect().height,
  );
  assert.equal(
    containerH,
    Math.max(prayersH, habiticaH),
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
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  await card.locator('.chip[data-key="notify_dailies"]').click(); // user switches dailies off
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.equal(puts.length, 1, 'exactly one save');
  assert.equal(puts[0].config.habitica.notify_dailies, false, 'the change was persisted');
  assert.equal(puts[0].config.habitica.notify_habits, false, 'untouched settings preserved');
  assert.equal(
    await cardToggleOn(card, '.chip[data-key="notify_dailies"]'),
    false,
    'the toggle did not revert',
  );
});

test('morning and weekly pickers appear only while their nudge is on', async () => {
  await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  await card.locator('.h-morning-enabled').click(); // on → off
  assert.equal(await cardRowVisible(card, '.h-morning-row'), false);
  await card.locator('.h-weekly-enabled').click(); // off → on
  assert.equal(await cardRowVisible(card, '.h-weekly-day-row'), true);
  assert.equal(await cardRowVisible(card, '.h-weekly-time-row'), true);
  assert.equal(await cardValue(card, '.h-weekly-day'), 'Sunday');
  assert.equal(await cardValue(card, '.h-weekly-time'), '19:00');
});

test('each send button dispatches its workflow with the right kind', async () => {
  const { dispatches } = await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });

  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');
  for (const sel of ['.h-send-evening', '.h-send-morning', '.h-send-weekly']) {
    await card.locator(sel).click();
    await page.waitForFunction((s) => !document.querySelector(s).disabled, sel, {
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
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  const sawToast = page.waitForFunction(
    () => document.getElementById('toast').textContent.includes('changed on another device'),
    null,
    { timeout: 10_000 },
  );
  await card.locator('.h-morning-enabled').click();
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
  assert.equal(await cardToggleOn(card, '.h-morning-enabled'), true, 'the toggle did not revert');
});

test('whitelist text, evening time, and streak stepper all persist', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  await card.locator('.h-whitelist').fill('deen, quran');
  await card.locator('.h-time').selectOption('22:00');
  await card.locator('.h-streak button[data-step="1"]').click(); // 21 → 22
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

test('a mid-typing whitelist edit survives the autosave remount without losing focus', async () => {
  // Regression pin: saveNow()'s success path calls applyState() → mountOwnTabCards()
  // → mod.mount(), which rebuilds the card's innerHTML unconditionally. Without the
  // card preserving a focused whitelist input across that rebuild, the field would get
  // wiped — reformatted to the just-saved parsed value and losing focus/cursor — the
  // moment the 1200ms autosave debounce fires while the user is still typing.
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  await card.locator('.h-whitelist').fill('deen,'); // mid-sentence: trailing comma, no space yet
  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );

  assert.equal(puts.length, 1, 'the debounced edit triggered exactly one save');
  assert.deepEqual(
    puts[0].config.habitica.tag_whitelist,
    ['deen'],
    'the parsed value still saved correctly',
  );
  assert.equal(
    await card.locator('.h-whitelist').inputValue(),
    'deen,',
    'the in-progress text (including the trailing comma) survived the post-save remount',
  );
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains('h-whitelist')),
    true,
    'focus stayed on the whitelist input after the remount',
  );
});

test('morning time picker persists into the morning section', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  await card.locator('.h-morning-time').selectOption('05:30');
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
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');
  assert.equal(
    await cardToggleOn(card, '.chip[data-key="notify_habits"]'),
    false,
    'fixture baseline: habits off',
  );

  await card.locator('.chip[data-key="notify_habits"]').click(); // user edits → autosave scheduled (1200ms debounce)
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_habits"]'), true);

  await hideFor(6); // longer than the 5-min staleness limit → guard reloads

  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'loaded ✓',
    null,
    { timeout: 10_000 },
  );
  assert.equal(puts.length, 0, 'the stale pending edit was never saved');
  assert.equal(
    await cardToggleOn(card, '.chip[data-key="notify_habits"]'),
    false,
    'edit dropped; server state repainted',
  );
});

test('a briefly hidden tab keeps its pending edit and saves normally', async () => {
  const { puts } = await stubBackend(page);
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-habitica', { timeout: 10_000 });
  await goToTab('habitica');
  const card = page.locator('#panel-habitica .card');

  await card.locator('.chip[data-key="notify_habits"]').click(); // edit → autosave scheduled
  await hideFor(2); // under the limit → guard must NOT interfere

  await page.waitForFunction(
    () => document.getElementById('status').textContent === 'saved ✓',
    null,
    { timeout: 10_000 },
  );
  assert.equal(puts.length, 1, 'the edit survived a brief hide and saved');
  assert.equal(puts[0].config.habitica.notify_habits, true);
  assert.equal(await cardToggleOn(card, '.chip[data-key="notify_habits"]'), true);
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

test('a custom card repaints a previously-saved value instead of its fallback', async () => {
  // fromConfig() only rehydrates state.ext for schema-driven plugins unless told about
  // custom-card ids too — this pins that wiring (page.js passes customCardOrder).
  // Without it, a custom card's saved value would revert to its default on every load/repaint.
  const config = {
    ...fixtureConfig(),
    ramadan: { enabled: false, suhoor_lead: 60, iftar_lead: 10 },
  };
  await stubBackend(page, { config });
  await openPage(page, server.origin);
  await page.waitForSelector('#tab-ramadan', { timeout: 10_000 });
  await goToTab('ramadan');

  const card = page.locator('#panel-ramadan .card');
  const toggle = card.locator('.toggle');
  await toggle.waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(
    await page.evaluate((el) => el.classList.contains('off'), await toggle.elementHandle()),
    true,
    'ramadan paints as off from the saved config',
  );
  const [suhoorStepper, iftarStepper] = await card.locator('.stepper').all();
  assert.equal(await suhoorStepper.locator('.n').textContent(), '60');
  assert.equal(await iftarStepper.locator('.n').textContent(), '10');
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
