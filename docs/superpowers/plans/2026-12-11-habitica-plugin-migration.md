# Habitica Plugin Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move `habitica`'s phone-page config UI off its hand-wired markup (`docs/index.html` + `docs/page.js` + dedicated `nudge*` fields in `docs/app.js`) onto the same `ownTab` custom-card mechanism `ramadan` already uses, with no user-visible change.

**Architecture:** Author `src/noterpiper/plugins/habitica/docs_card/card.js` (mirroring `src/noterpiper/plugins/ramadan/docs_card/card.js`'s structure) and generate it into `docs/cards/habitica.js` via the existing `scripts/gen_custom_cards.py`. In parallel, `docs/app.js`'s `fromConfig`/`toConfig` stop special-casing `habitica` and let it flow through the same generic `ext` round-trip (`state.ext.habitica` ↔ `config.habitica`) that `dates` and `ramadan` already use. `docs/page.js`/`docs/index.html` lose every `habitica`-specific line.

**Tech Stack:** Vanilla JS (ES modules, no build step) for the phone page; Python 3 for the plugin/generator; `node --test` for pure-logic unit tests; Playwright (`npm run test:page`) for browser e2e tests; `pytest` for the Python side.

**Spec:** `docs/superpowers/specs/2026-12-11-habitica-plugin-migration-design.md`

## Global Constraints

- Never touch `android/` in any sync or file operation.
- No `Co-Authored-By: Claude` trailers on commits.
- The local project directory is not a live git repo this session — do all git/test
  work in a scratch clone at
  `/tmp/claude-1000/-home-alpha-program-files-Projects-project-ongoing-project-habitica/<session-id>/scratchpad/repo`,
  synced with
  `rsync -a --exclude .git --exclude android --delete --filter='protect .git' --filter='protect android' SRC/ DST/`
  (local→scratch before branching, scratch→local after merging).
- This is one PR, one feature branch. Task 1 alone intentionally leaves the browser
  end-to-end untested against `npm run test:page` (it's gated by `node --test docs/`
  only) — that's expected mid-branch, not a regression to chase; Task 2 is what makes
  the full suite green again. Do not open the PR, and do not consider the branch
  "done," until Task 3's full-suite run is clean.
- Wait for both the `test` and `page-e2e` GitHub Actions checks to go green on the PR
  before merging — a local test pass alone is not the gate.
- No behavior change to the Python `HabiticaSource` plugin itself (`check()`,
  `summarize()`, the three push types) — this is a UI-layer move only.
- Drop the JS-side legacy `nudge`→`habitica` config-section fallback entirely. Do
  **not** touch `src/noterpiper/settings.py`'s separate `_LEGACY_SECTIONS` fallback or
  its tests in `tests/test_settings.py` — explicitly out of scope.

## Review Focus

- Nested sub-objects (`morning: {enabled, time}`, `weekly: {enabled, day, time}`)
  must round-trip through `ctx.setConfig`/`ctx.getConfig` as whole objects, landing in
  `config.habitica.morning`/`.weekly` in the exact same shape — not flattened or
  dotted. Pinned by Task 2's rewritten "morning time picker persists" e2e test.
- `tag_whitelist`: the generic `ext` round-trip in `toConfig` copies `state.ext.habitica.*`
  verbatim — it does **not** run `parseWhitelist()` the way the old hand-wired
  `toConfig` did. The card itself must parse the comma-separated text into a list (or
  `null` when empty) before calling `ctx.setConfig('tag_whitelist', ...)`. Pinned by
  Task 2's rewritten "whitelist text … persist" e2e test.
- A brand-new config with no `habitica` section at all (first run, nothing ever
  saved) must still paint every field at its correct default — `time` 21:30, `enabled`
  true, `streak_risk` 7, all three quiet-mode toggles true, whitelist empty/all tags,
  `morning` off at 06:00, `weekly` off at Sunday 19:00 — matching
  `HabiticaSource.defaults`. Pinned by a new e2e test added in Task 2 (no existing test
  covers the fully-absent-section case).
- The three "Send now" buttons must keep dispatching `notify.yml` with the right
  `{kind: 'evening'|'morning'|'weekly'}` body and keep disabling themselves while in
  flight, now wired through `ctx.dispatchWorkflow` inside the card instead of
  top-level `doNudge`. Pinned by Task 2's rewritten "each send button dispatches…" e2e
  test.
- Tab/swipe order shifts once `habitica` becomes a dynamically-injected `ownTab` card
  alongside `ramadan` (both inserted, alphabetically, before the static `dates` tab):
  the new order is prayers → habitica → ramadan → dates. Every e2e test hardcoding
  `tab-nudge`/`panel-nudge` must move to `tab-habitica`/`panel-habitica`, and the
  "exactly one panel active" test's fixed panel list must be updated. Pinned by Task
  2's updated swipe/tab-order/panel-list e2e tests.

---

### Task 1: `docs/app.js` — habitica flows through the generic `ext` round-trip

**Files:**
- Modify: `docs/app.js:177-263` (`fromConfig`, `toConfig`)
- Test: `docs/app.test.mjs`

**Interfaces:**
- Consumes: nothing new.
- Produces: `fromConfig(o, extSchema, customCardIds)` no longer returns
  `nudgeTime`/`nudgeEnabled`/`nudgeStreakRisk`/`nudgeDailies`/`nudgeHabits`/
  `nudgeTodos`/`nudgeWhitelist`/`morningEnabled`/`morningTime`/`weeklyEnabled`/
  `weeklyDay`/`weeklyTime` as top-level fields. `toConfig(s, base)` no longer reads
  those fields or writes a `habitica` section by hand — `habitica` is written purely
  via the existing generic `for (const [id, vals] of Object.entries(s.ext || {}))`
  loop, exactly like `dates`/`ramadan` today. Everything else `fromConfig`/`toConfig`
  already return/accept (`city`, `country`, `reminders`, `madhab`, `ext`, etc.) is
  unchanged. Task 2 (`docs/page.js`) depends on this: it stops reading/writing any
  `nudge*`/`morningEnabled`/`weeklyEnabled`/etc. field on `state`.

- [ ] **Step 1: Write the failing tests**

Replace the six habitica-specific tests in `docs/app.test.mjs` (the two legacy-`nudge`
tests, `toConfig writes the keyed shape`, `toConfig writes the at-risk streak…`, the
`quiet-mode filters` test, `an empty whitelist field saves as null`, and `morning +
weekly schedules round-trip`) with versions that exercise `habitica` purely through
`ext`, mirroring the existing `ramadan`-via-`ext` tests in the same file
(`fromConfig reads ramadan…`/`toConfig writes ramadan back…`). For example:

```js
test('fromConfig/toConfig round-trip habitica entirely through the generic ext slice', () => {
  const file = {
    habitica: {
      time: '22:00',
      enabled: false,
      streak_risk: 14,
      notify_dailies: false,
      notify_habits: true,
      notify_todos: true,
      tag_whitelist: ['deen', 'quran'],
      morning: { enabled: true, time: '05:30' },
      weekly: { enabled: true, day: 'Friday', time: '20:00' },
    },
  };
  const st = fromConfig(file, {}, ['habitica']);
  assert.deepEqual(st.ext.habitica, file.habitica);
  assert.equal(st.nudgeTime, undefined);
  assert.equal(st.morningEnabled, undefined);
  const back = toConfig(st, file);
  assert.deepEqual(back.habitica, file.habitica);
});

test('toConfig drops the legacy nudge section and never resurrects it from habitica', () => {
  // No customCardIds passed here on purpose: this pins the no-ext-slice-at-all case
  // (habitica unknown to fromConfig), distinct from the ext-round-trip test above.
  const legacy = { nudge: { time: '21:30', enabled: true } };
  const back = toConfig(fromConfig(legacy), legacy);
  assert.equal(back.nudge, undefined);
  assert.equal(back.habitica, undefined); // ext stays {} → nothing written
});
```

Keep the existing `dates`/`ramadan`/generic-`ext` tests untouched — they already prove
the mechanism this task relies on.

- [ ] **Step 2: Run the new tests to verify they fail**

Run: `node --test docs/app.test.mjs`
Expected: the two new tests FAIL (old `fromConfig`/`toConfig` still special-case
`habitica`); every untouched pre-existing test still PASSes.

- [ ] **Step 3: Implement the `fromConfig`/`toConfig` changes in `docs/app.js`**

In `fromConfig`: delete the `nudge`/`sub`/`morning`/`weekly` locals and every
`nudge*`/`morningEnabled`/`morningTime`/`weeklyEnabled`/`weeklyDay`/`weeklyTime` key
from the returned object. `habitica` now gets its slice purely from the existing
`for (const id of new Set([...Object.keys(extSchema), ...customCardIds]))` loop (it's
already there for `ramadan`/`dates` — no loop change needed, just remove the
hand-built duplicate).

In `toConfig`: delete the whole hand-built `habitica: {...}` block from `next`; stop
reading `s.nudgeTime`/`s.nudgeEnabled`/etc. `habitica` is now written purely by the
existing generic `for (const [id, vals] of Object.entries(s.ext || {})) next[id] = ...`
loop. Keep both `delete next.nudge` and `delete next.reminders` exactly as they are —
`next` still spreads `...base`, so an old file's leftover `base.nudge` section still
needs dropping on save.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test docs/app.test.mjs`
Expected: PASS, all tests.

- [ ] **Step 5: Commit**

```bash
git add docs/app.js docs/app.test.mjs
git commit -m "habitica config now round-trips through the generic ext mechanism"
```

---

### Task 2: the custom card + the UI cutover

**Files:**
- Create: `src/noterpiper/plugins/habitica/docs_card/card.js`
- Generate (via script, not by hand): `docs/cards/habitica.js`, `docs/custom_cards.json`
- Modify: `docs/index.html:137` (CSS), `docs/index.html:316-361` (remove panel-nudge),
  `docs/index.html:381-384` (remove tab-nudge)
- Modify: `docs/page.js` (remove every habitica-specific line — see Step 3 list below)
- Modify: `ARCHITECTURE.md:136-144`, `PLUGIN-AUTHORING.md:205-206` (wording)
- Test: `e2e/config-page.test.mjs`

**Interfaces:**
- Consumes: Task 1's `fromConfig`/`toConfig` (habitica now flows only through `ext`).
  The card module's exports follow the exact shape `ramadan`'s does:
  `ownTab: boolean`, `color: string`, `icon: string` (SVG), `labelIcon: string` (SVG),
  `mount(container: HTMLElement, ctx) => void`, where `ctx` is
  `{getConfig(key, fallback), setConfig(key, value), ghGetVar, esc, dispatchWorkflow(file, inputs, btn)}`
  (the existing contract in `docs/page.js`'s `mountCustomCard`/`mountOwnTabCards` — no
  change to that contract).
- Produces: nothing further downstream depends on this task — it's the end state.

- [ ] **Step 1: Write `src/noterpiper/plugins/habitica/docs_card/card.js`**

Structure it exactly like `src/noterpiper/plugins/ramadan/docs_card/card.js` (same
`paintToggle`/stepper-loop idioms), with these exact pinned values:

```js
export const ownTab = true;
export const color = 'var(--green,#1FA86B)';
```

Reuse, byte-for-byte, the SVG markup currently at:
- `docs/index.html:317-319` for `labelIcon` (white fill, used in the colored-circle panel label)
- `docs/index.html:382-383` for `icon` (ink fill, used in the tab bar)

(No `title` export needed — the default `id.capitalize()` already yields "Habitica".)

`mount(container, ctx)` must render, in this order, matching the current panel's rows
exactly (labels/hints verbatim from `docs/index.html:320-358`):

| Row | Control | Key | Default | Notes |
|---|---|---|---|---|
| Time | `<select>`, half-hour slots 18:00–23:30 | `time` | `'21:30'` | build its own `slots(18,23)` helper inline (same algorithm as `docs/page.js`'s `renderMethods()`, now duplicated into the card since the card is self-contained) |
| Habitica nudge | toggle | `enabled` | `true` | gates the whole options block below, same as `ramadan`'s `paintToggle` pattern |
| At-risk streak | stepper, bounds 1–60, step ±1 | `streak_risk` | `7` | |
| Include in nudge | 3 chips: Dailies/Habits/Todos | `notify_dailies`/`notify_habits`/`notify_todos` | `true` each | each chip toggles its own `.off` class independently, same idea as `ramadan`'s toggle but per-chip |
| Tag whitelist | text input, placeholder "all tags" | `tag_whitelist` | — | **on input, parse the comma-separated text into a lowercase-trimmed array, or `null` if empty, before calling `ctx.setConfig`** — this parsing used to happen in `toConfig`; it must now happen here (see Review Focus). Display value: join a saved array back into `', '`-separated text, same as the old `fromConfig`'s `nudgeWhitelist` did. |
| Morning briefing | toggle | `morning.enabled` | `false` | stored as a whole sub-object: read via `ctx.getConfig('morning', {enabled:false,time:'06:00'})`, write via `ctx.setConfig('morning', {...current, enabled: next})` |
| Morning time (row hidden unless morning.enabled) | `<select>`, slots 4:00–11:30 | `morning.time` | `'06:00'` | same nested-object read/write pattern |
| Weekly digest | toggle | `weekly.enabled` | `false` | nested object, same pattern, default `{enabled:false,day:'Sunday',time:'19:00'}` |
| Weekly day (row hidden unless weekly.enabled) | `<select>`, Monday…Sunday | `weekly.day` | `'Sunday'` | |
| Weekly time (row hidden unless weekly.enabled) | `<select>`, slots 8:00–22:30 | `weekly.time` | `'19:00'` | |
| Send now | 3 buttons: 🌙 Evening / 🌅 Morning / 📊 Weekly | — | — | each `onclick = () => ctx.dispatchWorkflow('notify.yml', { kind: 'evening'|'morning'|'weekly' }, btn)` |

Reuse the existing shared CSS classes (`.row`, `.toggle`, `.stepper`, `.chip-row`,
`.chip`, `.text`, `.sendblock`, `.sendnow`) by building the same markup shapes
`docs/index.html:320-358` already uses — don't invent new classes.

- [ ] **Step 2: Generate the manifest + copied card**

Run: `python scripts/gen_custom_cards.py`
Expected output: `wrote docs/custom_cards.json + docs/cards/ (2 plugins: habitica, ramadan)`

- [ ] **Step 3: Run the Python-side drift/manifest tests**

Run: `pytest tests/test_custom_cards.py -v`
Expected: PASS — confirms `docs/custom_cards.json` and `docs/cards/habitica.js` match
the generator's output, and the generic manifest tests still pass with `habitica`
included.

- [ ] **Step 4: Cut `docs/page.js` and `docs/index.html` over**

In `docs/index.html`:
- Change the CSS selector at `docs/index.html:137` from `#nudgeTime` to a class
  `.timesel`; give the card's evening-time `<select>` (Step 1) that class so it keeps
  the same narrow, centered, bold styling.
- Delete the `<div class="panel" id="panel-nudge">…</div>` block
  (`docs/index.html:316-361`).
- Delete the `<button class="tab" id="tab-nudge" …>…</button>` block
  (`docs/index.html:381-384`).

In `docs/page.js`:
- `LEGACY_HAND_WIRED`: change `['prayer', 'habitica']` to `['prayer']`.
- In `renderMethods()`: delete the `nudgeTime`/`morningTime`/`weeklyTime`/`weeklyDay`
  `innerHTML` assignments (the `<select>`s they targeted no longer exist in the static
  DOM — the card builds its own).
- In `bind()`: delete every habitica-specific `wireToggle(...)`/`wireStepper(...)` call
  and the `nudgeWhitelist`/`morningTime`/`weeklyDay`/`weeklyTime` `onchange`/`oninput`
  handlers, and the `g('nudgeTime').onchange` handler. Keep `g('madhab').onchange` and
  everything location/city/prayer-related.
- In `readForm()`: delete the `state.nudgeTime = g('nudgeTime').value.trim();` line.
- In `paint()`: change
  `g('save').disabled = st !== 'valid' || !validTime(g('nudgeTime').value);` to
  `g('save').disabled = st !== 'valid';` (a fixed-option `<select>` can never hold an
  invalid time, so this guard has no equivalent need once `nudgeTime` stops being a
  page-level global element — see the design doc's builder-check notes).
- In `saveNow()`: delete the
  `if (!validTime(g('nudgeTime').value)) { ...; return; }` block.
- In the repaint function (`docs/page.js:943-951` region): delete every
  `setSel`/toggle-paint/value-set line for `nudgeTime`/`nudgeEnabled`/`streakVal`/
  `nudgeDailies`/`nudgeHabits`/`nudgeTodos`/`nudgeWhitelist`/`morningEnabled`/
  `weeklyEnabled`/`morningTime`/`weeklyDay`/`weeklyTime`, and the two calls
  `updateMorningWeeklyRows(); updateNudgeOpts();`.
- Delete the now-dead `updateNudgeOpts()` and `updateMorningWeeklyRows()` function
  definitions entirely.
- Delete `const doNudge = ...` and the three
  `document.getElementById('send*').onclick = () => doNudge(...)` lines (replaced by
  the card's own `ctx.dispatchWorkflow` calls).
- Remove the now-unused `validTime` import from the top of the file (confirm no other
  call site remains — there shouldn't be one after the two removals above).

- [ ] **Step 5: Rewrite `e2e/config-page.test.mjs`**

Update every test that references `#tab-nudge`/`#panel-nudge`/`nudgeTime`/
`nudgeEnabled`/`streakVal`/`nudgeDailies`/`nudgeHabits`/`nudgeTodos`/`nudgeWhitelist`/
`morningEnabled`/`morningTimeRow`/`morningTime`/`weeklyEnabled`/`weeklyDayRow`/
`weeklyTimeRow`/`weeklyDay`/`weeklyTime`/`sendEvening`/`sendMorning`/`sendWeekly` to
instead target `#tab-habitica`/`#panel-habitica .card`-relative locators, following
the pattern already proven for `ramadan` (`page.waitForSelector('#tab-habitica', ...)`,
`page.locator('#panel-habitica .card')`, asserting on `puts.at(-1).config.habitica`).
Specifically:

- `loading paints every habitica control from config.json`, `a filter toggle saves
  once and does not revert`, `morning and weekly pickers appear only while their
  nudge is on`, `a concurrent writer causes a visible merge…`, `whitelist text,
  evening time, and streak stepper all persist`, `morning time picker persists into
  the morning section`, `a long-hidden tab drops its pending edit…`, `a briefly
  hidden tab keeps its pending edit…`: rewrite to query within
  `page.locator('#panel-habitica .card')` instead of fixed global IDs, after
  `await page.waitForSelector('#tab-habitica', { timeout: 10_000 })` +
  `await goToTab('habitica')`.
- `the tab bar shows exactly one panel at a time, Prayers by default`: update the
  expected `panelState()` list to
  `[['panel-prayers', true], ['panel-habitica', false], ['panel-ramadan', false], ['panel-dates', false]]`
  and the `for (const name of [...])` loop to `['habitica', 'ramadan', 'dates', 'prayers']`.
- `swiping left/right…` and `dragging past the threshold…` and `mid-drag, the
  container is sized…` and `releasing a drag under the threshold…`: update every
  `tab-nudge`/`panel-nudge` reference to `tab-habitica`/`panel-habitica`, and update
  the swipe-sequence assertions to the new order (prayers → habitica → ramadan →
  dates).
- `each send button dispatches its workflow with the right kind`: update the three
  send-button selectors to whatever the card's markup uses (query within
  `#panel-habitica .card`), keeping the same expected
  `[['notify.yml','evening'],['notify.yml','morning'],['notify.yml','weekly'],['ramadan.yml',undefined]]`
  dispatch sequence.
- Add one new test for the Review Focus item with no existing coverage: open the page
  with a config that has **no `habitica` key at all**, go to the habitica tab, and
  assert every control paints its documented default (time 21:30, enabled on, streak
  22… no — streak 7, all three quiet-mode chips on, whitelist empty, morning off at
  06:00, weekly off at Sunday 19:00).

- [ ] **Step 6: Update the two docs call-outs**

In `ARCHITECTURE.md:136-144`: the "Known gap" note should no longer list `habitica`
among the plugins that "still hand-build their phone-page card" — only `prayer` does
now. Keep the rest of the paragraph's structure; reword minimally.

In `PLUGIN-AUTHORING.md:205-206`: change "the template to follow for `prayer` and
`habitica` next" to "the template to follow for `prayer` next," and mention `habitica`
alongside `ramadan` as a worked example if it reads naturally.

- [ ] **Step 7: Run the full non-Python test suite**

Run: `node --test docs/` and `npm run test:page`
Expected: PASS, all tests (this is the first point in the branch where both suites are
green together).

- [ ] **Step 8: Commit**

```bash
git add src/noterpiper/plugins/habitica/docs_card/card.js docs/cards/habitica.js \
  docs/custom_cards.json docs/index.html docs/page.js e2e/config-page.test.mjs \
  ARCHITECTURE.md PLUGIN-AUTHORING.md
git commit -m "migrate habitica's config UI onto the ownTab custom-card mechanism"
```

---

### Task 3: full verification + PR

**Files:** none (verification/process only)

**Interfaces:**
- Consumes: the finished branch from Tasks 1–2.
- Produces: a merged PR.

- [ ] **Step 1: Sync local → scratch clone**

```bash
rsync -a --exclude .git --exclude android --delete --filter='protect .git' --filter='protect android' \
  /home/alpha/program_files/Projects/project_ongoing/project_habitica/ \
  /tmp/claude-1000/-home-alpha-program-files-Projects-project-ongoing-project-habitica/<session-id>/scratchpad/repo/
```

- [ ] **Step 2: Run the full suite in the scratch clone**

Run, from the scratch clone: `pytest`, `node --test docs/`, `npm run test:page`,
`ruff check .`, `ruff format --check .`, `npx biome ci .`
Expected: all clean.

- [ ] **Step 3: Branch, commit (if anything is uncommitted), push, open the PR**

Normal flow — branch off `main`, push, `gh pr create`. No `Co-Authored-By: Claude`
trailer.

- [ ] **Step 4: Wait for CI, then sync scratch → local**

Run: `gh pr checks <N>` until both `test` and `page-e2e` are green.
Then sync the merged state back:
```bash
rsync -a --exclude .git --exclude android --delete --filter='protect .git' --filter='protect android' \
  /tmp/claude-1000/-home-alpha-program-files-Projects-project-ongoing-project-habitica/<session-id>/scratchpad/repo/ \
  /home/alpha/program_files/Projects/project_ongoing/project_habitica/
```

- [ ] **Step 5: Merge**

Merge once CI is green and review is satisfied.
