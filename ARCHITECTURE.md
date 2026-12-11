# Architecture

NoterPiper is a serverless **notification engine**: a small core plus pluggable
sources, delivered to your phone with no server, no cost, and no dependencies. It
ships with five plugins today — **prayer reminders**, an optional **Habitica nightly
nudge**, **Ramadan** extras, generic **date reminders**, and an opt-in **gym** nudge —
and new ones drop in
without touching the core: a plugin is **auto-discovered**, never registered by hand
(see [PLUGIN-AUTHORING.md](PLUGIN-AUTHORING.md), the single source of truth for how to
write one).

## The shape: three decoupled layers

| Layer | Responsibility | Today |
|---|---|---|
| **Sources** (plugins) | decide *what* to notify, and *when* | `prayer`, `habitica`, `ramadan`, `dates`, `gym` |
| **Engine** | asks each source what's due, de-dupes, routes | `engine/engine.py` |
| **Channels** | decide *how* to deliver | `ntfy`, `webhook` |

The engine depends only on the `Source` and `Channel` *interfaces*, never on a
concrete plugin — which is what lets new sources plug in untouched (Dependency
Inversion). Full design + how to write a plugin: **[PLUGINS.md](PLUGINS.md)**.

## How it works

```mermaid
flowchart TB
    cron["cron-job.org<br/>free timer · every ~2 min"]

    subgraph gh["GitHub Actions · free compute"]
        pr["prayers.yml<br/>engine trigger"]
        no["notify.yml<br/>on-demand nudge button"]
        ka["keepalive.yml<br/>monthly"]
    end

    subgraph app["run_engine.py · pure Python standard library"]
        eng["Engine<br/>ask each source · dedupe · route"]
        prayer["PrayerSource"]
        habitica["HabiticaSource"]
        others["…every other auto-discovered Source<br/>(ramadan, dates, yours)"]
        ntfyc["NtfyChannel"]
    end

    aladhan["Aladhan<br/>prayer times"]
    habiticaapi["Habitica<br/>tasks · read-only"]
    ntfy["ntfy.sh<br/>live push"]
    phone["📱 phone"]

    cron ==>|dispatches| pr --> eng
    no ==>|force habitica| eng
    eng --> prayer --> aladhan
    eng --> habitica --> habiticaapi
    eng --> others
    eng --> ntfyc --> ntfy
    ntfy ==>|rings when due| phone
    ka -. keeps the repo active .-> gh
```

(Simplified — every discovered plugin runs the same way; `prayer`/`habitica` are drawn
only because they talk to an external API worth naming.)

**The run** — every ~2 minutes, cron-job.org dispatches `prayers.yml`, which runs
`run_engine.py`:

1. Load settings and map them into each plugin's **config slice** (`config.json` stays
   flat, so the phone page is unaffected).
2. `Engine.run(now, config)` asks **every source** `check(now, slice) → [Notification]`.
3. Each due notification is delivered **once** through `NtfyChannel` — ntfy's own
   recent-message cache is the "already sent today" store (no database needed).

A source or a single delivery that fails is isolated, so one can never stop the
others. The on-demand **"send now"** button (`notify.yml`) runs the same entry point
with `FORCE_SOURCE=habitica`, firing just the nudge immediately.

<div align="center"><img src="assets/one-run.svg" width="620" alt="What happens in one run, step by step"></div>

## Why this is a good build

- **Serverless & free.** Nothing to host, pay for, or patch. GitHub Actions is the
  compute, a free external timer is the clock, ntfy is delivery, Habitica/Aladhan are
  the data.
- **Extensible by design.** A new reminder type is one class satisfying the `Source`
  contract, dropped into `src/noterpiper/plugins/` (or `pip install`ed with a
  `noterpiper.plugins` entry point) — **auto-discovered**, never registered by hand.
  The engine never changes (Open/Closed).
- **Live & self-correcting.** Settings are re-read every run, so a change applies in
  minutes. A configurable due-window plus ntfy-cache de-dup means a late or skipped
  tick is caught by the next run, never double-sending.
- **No dependencies.** Pure Python standard library — nothing can rot or need upgrades.
  (`pytest` only runs the tests.)
- **Resilient by construction.** All HTTP goes through one layer with retries +
  backoff (no pointless retry on a genuine 4xx). Failed runs email you — fails loudly.
- **Dependable trigger.** GitHub's own `cron` can stall on a quiet repo, so the engine
  is driven by an external free timer calling `workflow_dispatch`, which GitHub honours.

## Components

<div align="center"><img src="assets/code-map.svg" width="680" alt="The code, mapped — which file does what"></div>

| Path | Role |
|---|---|
| `scripts/run_engine.py` | Entry point — map settings → slices, run the engine |
| `src/noterpiper/engine/types.py` | `Notification` — the immutable value object every layer passes |
| `src/noterpiper/engine/plugin.py` | `Source` — the plugin contract (`id` + `check`) |
| `src/noterpiper/engine/channel.py` | `Channel` — the delivery contract (`send` + `already_sent`) |
| `src/noterpiper/engine/engine.py` | `Engine` — the orchestrator loop |
| `src/noterpiper/engine/registry.py` | Plugin **auto-discovery** — in-repo (`pkgutil`) + pip-installed (entry points) |
| `src/noterpiper/engine/config.py` | Generic per-plugin config merge (`defaults ← location ← user overrides`) |
| `src/noterpiper/channels/ntfy.py` · `webhook.py` | `NtfyChannel` / `WebhookChannel` — delivery + dedup |
| `src/noterpiper/plugins/prayer/` | `PrayerSource` (+ its README) |
| `src/noterpiper/plugins/habitica/` | `HabiticaSource` (+ its README) |
| `src/noterpiper/plugins/ramadan/` | `RamadanSource` (+ its README) |
| `src/noterpiper/plugins/dates/` | `DatesSource` — reference plugin using the generic config-schema UI |
| `src/noterpiper/plugins/gym/` | `GymSource` — reference plugin using a custom card (`docs_card/card.js`) |
| `scripts/gen_custom_cards.py` | Collects every plugin's `docs_card/card.js` into `docs/custom_cards.json` + `docs/cards/` |
| `src/noterpiper/net.py` | Resilient HTTP (retries, backoff) — the only network layer |
| `src/noterpiper/api.py` | Read-only Habitica client (optional) |
| `src/noterpiper/config.py` · `settings.py` | Env/`.env` access · `config.json` → typed `Settings` |
| `config.json` | Owner-editable settings (flat), mapped into plugin slices at run time |
| `scripts/gen_plugin_schema.py` | Collects every plugin's `config_schema` into `docs/plugins.schema.json` |
| `docs/` | Phone config page (GitHub Pages) — edits `config.json` via the GitHub API |
| `.github/workflows/*` | `prayers` (engine trigger) · `notify` (nudge button) · `schema` (regen on plugin change) · `keepalive` · `ci` |

## Writing a plugin

A plugin is one class with an `id` and `check(now, config) → list[Notification]`,
dropped into `src/noterpiper/plugins/` or shipped as a pip package with a
`noterpiper.plugins` entry point. **Nothing is registered by hand** — the engine
discovers it (`engine/registry.py`), gives it a config slice (`engine/config.py`), and
— if it declares `config_schema` — the phone page renders its controls automatically,
with no app code to write.

**[PLUGIN-AUTHORING.md](PLUGIN-AUTHORING.md) is the single, authoritative how-to** —
don't duplicate it here; it's kept in sync with `registry.py` and
`gen_plugin_schema.py` directly. See also **[PLUGINS.md](PLUGINS.md)** for what ships
today, and the plugin READMEs for worked examples.

> **Known gap (being fixed):** `prayer` and `habitica` predate both the `config_schema`
> mechanism and the custom-card extension point, and still hand-build their phone-page
> card directly in `docs/page.js`, bypassing the generic systems a new plugin gets for
> free. `dates` uses `config_schema`; `gym` is the worked example for a custom card
> (richer UI than plain fields, with zero edits to `docs/page.js` or `docs/index.html` —
> see PLUGIN-AUTHORING.md §5.5); `ramadan` was the first of the three legacy cards
> migrated onto the custom-card mechanism, using its `ownTab` option to keep its own
> dedicated tab with no UX change. Migrating `prayer` and `habitica` the same way is
> tracked as follow-up work.

## Editing from your phone

`docs/` is a static page served by GitHub Pages (no build, no libraries). It reads
`config.json` publicly and writes it back through the GitHub Contents API using a
fine-grained token you paste once, kept only in your browser. Changes apply within a
few minutes — the engine re-reads settings every run. The nudge can also be fired on
demand via `workflow_dispatch`.
