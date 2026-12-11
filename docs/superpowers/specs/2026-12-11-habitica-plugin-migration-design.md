# Habitica plugin: migrate off hand-wired config UI

## Intent / why

`prayer` and `habitica` are the only two plugins whose config UI is hand-written
directly in the shared page code (`docs/index.html` markup + `docs/page.js` logic +
dedicated `nudge*` fields in `docs/app.js`'s `fromConfig`/`toConfig`). Every other
plugin — `dates` via `config_schema`, `ramadan` via a custom card — is self-contained:
its config logic lives entirely in its own plugin file, and the shared page code knows
nothing about its specific field names. This is a documented gap (`ARCHITECTURE.md`)
and was independently reconfirmed by two prior audits (a coupling-cost finding, and
separately an ISP/encapsulation violation in `fromConfig`/`toConfig` hardcoding these
two plugins' exact keys).

This migrates `habitica` onto the same custom-card mechanism `ramadan` already uses,
closing the gap for one of the two remaining plugins. `prayer` is out of scope —
tracked separately, done second.

## Goals

- `habitica`'s config UI (markup + behavior) is unchanged from the user's point of
  view: same fields, same layout, same "Send now" buttons, same save behavior.
- `docs/page.js` and `docs/index.html` no longer contain anything specific to
  `habitica` (no `nudge*` IDs, no habitica-specific wiring).
- `docs/app.js`'s `fromConfig`/`toConfig` no longer have dedicated `nudge*` state
  fields or habitica-specific logic — `habitica` config round-trips through the same
  generic `ext` mechanism (`state.ext.habitica` ↔ `config.habitica`) that `dates` and
  `ramadan` already use.
- The legacy `nudge` config-section fallback in `docs/app.js` (pre-rename
  compatibility, covering config.json files saved before the plugin was renamed from
  `nudge` to `habitica`) is dropped — confirmed with the user, low risk
  (solo-maintained project, one config file in active use, auto-migrates on next save
  even without this). Scoped to the JS side only: `src/noterpiper/settings.py` has its
  own, independent legacy-shape fallback (`_LEGACY_SECTIONS = {"nudge": "habitica"}`,
  with tests in `tests/test_settings.py`) that is **not** touched by this PR — it's
  orthogonal backward-compat, not UI coupling, and removing it is a separate, optional
  follow-up if ever wanted.
- `habitica` gets a real tab-bar entry (`ownTab`), exactly as it has one today.

## Non-goals

- `prayer`'s migration — separate PR, not started here.
- Any behavior change to the Python `HabiticaSource` plugin itself (`check()`,
  `summarize()`, the three push types) — this is a UI-layer move only.
- Any change to `config_schema` vocabulary — this plugin doesn't use `config_schema`
  at all; it uses a custom card, like `ramadan`.

## Anti-goals

- Don't invent new shared mechanisms (new schema field types, new card
  capabilities) speculatively. If something habitica's UI needs isn't already
  supported by the custom-card `ctx` API `ramadan` uses, build it narrowly for
  habitica's card, matching how `ramadan`'s card builds its own markup inline.

## Constraints

- Never touch `android/` in any sync.
- No `Co-Authored-By: Claude` trailers.
- Local project dir isn't a live git repo this session — real git/test work happens in
  a scratch clone at
  `/tmp/claude-1000/-home-alpha-program-files-Projects-project-ongoing-project-habitica/<session-id>/scratchpad/repo`,
  synced both ways with
  `rsync -a --exclude .git --exclude android --delete --filter='protect .git' --filter='protect android' SRC/ DST/`
  (local→scratch before branching, scratch→local after merging). See
  `/home/alpha/program_files/Projects/project_ongoing/HANDOFF.md` (one directory above
  this repo, not inside it) for the longer write-up this came from.
- Wait for both `test` and `page-e2e` CI checks green before merging; local test runs
  alone aren't the gate.

## Approaches considered

1. **Custom card mirroring `ramadan` exactly (chosen).** Move the panel's markup and
   JS into the plugin's own card source, `src/noterpiper/plugins/habitica/docs_card/card.js`
   (`ownTab = true`), using `ctx.getConfig`/`ctx.setConfig` and `ctx.dispatchWorkflow()`
   for the three send-now buttons. Proven pattern, zero changes to the shared schema
   renderer. Note: `docs/cards/habitica.js` is a **generated copy**, not the source —
   see "What's left to the builder."
2. **Hybrid** — simple fields via `config_schema`, chip-row + send-now buttons as a
   small custom card. Rejected: `config_schema` has no chip-group or action-button
   field type yet, and no plugin currently stores nested config
   (`morning: {enabled, time}`) through the schema path — building that out adds more
   shared-code surface area, which cuts against the point of the migration.
3. **Fully declarative** — extend `config_schema` with new field types so habitica
   needs zero custom JS. Rejected: highest effort, benefits no plugin yet
   (speculative generality), and it's not what `ramadan` did for the same shape of
   problem.

## What the custom card needs to reproduce (from the current hand-wired UI)

All currently in `docs/index.html` `#panel-nudge` + wiring in `docs/page.js`:

- Evening nudge: time `<select>` (18:00–23:xx slots) + enabled toggle.
- Stepper: at-risk streak days (1–60).
- Chip-row: 3 independent toggles (dailies / habits / todos).
- Text field: tag whitelist (comma-separated, free text).
- Morning briefing: enabled toggle + time `<select>`, row hidden when off.
- Weekly digest: enabled toggle + day `<select>` + time `<select>`, rows hidden when off.
- Three "Send now" buttons (evening / morning / weekly), each disabling itself while
  the request is in flight and dispatching a GitHub Actions workflow — same mechanism
  as `ramadan`'s `#ramTest` button (`ctx.dispatchWorkflow()`), but habitica's buttons
  need to pass which push type to send (check how `ramadan`'s single-button case does
  `dispatchWorkflow(name, inputs, button)` — habitica needs non-null `inputs`, unlike
  ramadan's `undefined`).
- Config shape is nested: `morning: {enabled, time}`, `weekly: {enabled, day, time}` —
  `ctx.getConfig`/`setConfig` need to handle (or the card needs to read/write) these as
  sub-objects, not flat keys. Confirm how `ctx.getConfig` behaves with a dotted/nested
  key, or write nested objects directly via `ctx.setConfig('morning', {...})`.

## What's left to the builder

- Author the card at `src/noterpiper/plugins/habitica/docs_card/card.js` (the real
  source, matching `ramadan`'s layout: `src/noterpiper/plugins/ramadan/docs_card/card.js`
  → generated into `docs/cards/ramadan.js`), then run
  `python scripts/gen_custom_cards.py` to produce `docs/cards/habitica.js` and update
  the manifest. **Never hand-edit `docs/cards/habitica.js` directly** — `pytest`
  (`tests/test_custom_cards.py::test_committed_manifest_and_cards_are_in_sync_with_the_generator`)
  checks the committed generated copy matches the generator's output, and that test is
  part of the `test` CI gate.
- Exact markup/CSS reuse vs. rewrite inside the card — the existing classes (`.row`,
  `.toggle`, `.stepper`, `.chip-row`, `.sendnow`, etc.) are shared/global CSS, so the
  card's `innerHTML` can reuse them directly, same as `ramadan`'s card does.
- Rewriting the ~30 e2e assertions in `e2e/config-page.test.mjs` that target old
  element IDs (`#nudgeTime`, `#nudgeDailies`, `#nudgeWhitelist`, etc.) to the new
  card's structure — follow the pattern already used for `ramadan`'s tests
  (`page.waitForSelector('#tab-habitica', ...)`, `page.locator('#panel-habitica .card')`
  relative queries, asserting on `puts.at(-1).config.habitica`).
- Rewriting the unit tests in `docs/app.test.mjs` that assert on `nudgeTime`,
  `nudgeEnabled`, `nudgeStreakRisk`, etc. as named `fromConfig`/`toConfig` fields, and
  the two legacy-`nudge`-section migration tests (drop them; replace with whatever
  confirms `habitica` round-trips generically through `ext`, matching the `ramadan`
  equivalent in the same file if one exists).
- `docs/index.html`: remove `#panel-nudge` markup and `#tab-nudge`; confirm
  `injectOwnTabCards()` builds the tab/panel the same way it does for `ramadan`.
- `docs/page.js`: remove `'habitica'` from `LEGACY_HAND_WIRED`, remove all
  `nudge*`-ID wiring (`wireToggle('nudgeEnabled', ...)` etc., lines ~364–390,
  429, 460–469, 943–951).
- `docs/app.js`: remove `nudgeTime`/`nudgeEnabled`/`nudgeStreakRisk`/`nudgeDailies`/
  `nudgeHabits`/`nudgeTodos`/`nudgeWhitelist` from `fromConfig`'s returned object and
  from `toConfig`'s input handling; remove the `sec('nudge')` legacy fallback and the
  `delete next.nudge` line (habitica now flows through the generic `ext` loop only).
- Confirm `docs/plugins.schema.json` needs no change (habitica was never in there —
  it's excluded via `LEGACY_HAND_WIRED` filtering in `loadExtSchema()`, which also
  needs that entry removed... actually no: removing `'habitica'` from
  `LEGACY_HAND_WIRED` would make `loadExtSchema()` stop filtering it out of
  `extSchema`, but habitica still has no `config_schema`, so this is a no-op either
  way — confirm this with a quick read before assuming).
- Run `pytest`, `node --test docs/`, `npm run test:page`, `ruff`, `npx biome ci .`
  clean in both the local dir and the scratch clone before opening the PR.
- One PR, normal review flow, wait for CI green before merge.
