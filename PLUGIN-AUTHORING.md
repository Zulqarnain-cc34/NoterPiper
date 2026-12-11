# Writing a NoterPiper plugin

NoterPiper is a tiny notification **engine** with a plugin ecosystem. The architecture is
**Sources → Engine → Channels**: a **Source** (a plugin) decides *what* to tell you and
*when*; the engine routes it; a **Channel** delivers it (ntfy, webhook, …). The engine
depends only on the `Source` / `Channel` *contracts*, never on any concrete plugin — so
**adding a plugin never touches the engine** (dependency inversion + open/closed).

A plugin is **one class**. This guide shows how to write one. The smallest working example
lives in [`examples/plugin_template/`](examples/plugin_template/) — copy it to start.

---

## 1. The contract

A Source satisfies this protocol ([`engine/plugin.py`](src/noterpiper/engine/plugin.py)):

```python
class Source(Protocol):
    id: str                                                   # short, stable, unique
    def check(self, now: datetime, config: dict) -> list[Notification]: ...
```

- **`id`** — e.g. `"weather"`. Also the **key for your config slice** (you get `config` for
  *your* plugin only). Keep it stable; it's used for dedup grouping and config.
- **`check(now, config)`** — called every engine run (~every few minutes) with a
  timezone-aware `now`. Return the notifications **due right now**; return `[]` when
  nothing is due. Pure and testable — all time comes in via `now`.

## 2. The Notification you return

([`engine/types.py`](src/noterpiper/engine/types.py) — an immutable value object.)

```python
Notification(
    title,            # str — ASCII only (ntfy puts it in an HTTP header; emoji there breaks delivery)
    body,             # str — the message (emoji fine here)
    priority="default",   # min | low | default | high | max | urgent
    tags=(),          # ntfy tags → icons, e.g. ("mosque",) or ("crescent_moon",) for 🌙
    dedup_key=None,   # set a stable key → delivered at most once/day; None → always delivered
)
```

> **Emoji rule:** put emoji in the **body** or via **tags**, never in the **title**.

## 3. A minimal plugin

```python
from noterpiper.engine import Notification

class WeatherSource:
    id = "weather"
    def check(self, now, config):
        if not config.get("enabled", False):
            return []
        # … fetch / compute what's due now …
        return [Notification("Weather", "Rain after 3pm — take an umbrella",
                             priority="default", tags=("umbrella",), dedup_key="weather")]
```

Fire only when something is **due** — gate on the time and on `config`. Reuse the
`_due_now(now, "HH:MM")` helper pattern from the template or the prayer/habitica plugins.

## 4. Where it goes — and auto-discovery

Put your package under **`src/noterpiper/plugins/<your_id>/`** with an `__init__.py` that
defines your Source class. That's it — the engine **auto-discovers** every Source in that
folder ([`engine/registry.py`](src/noterpiper/engine/registry.py)); there is **no list to
edit**. Drop the folder in, and it runs on the next cycle.

## 5. Config

The engine hands your `check()` **your slice**: `config` is already `config[your_id]`.
Users set it in `config.json` under your id:

```json
{ "weather": { "enabled": true, "city": "Lahore" } }
```

### Defaults

Declare them on your Source class — the engine merges
`defaults ← shared location (if you want it) ← the user's config[your_id]` and hands you the
result. **No app code to touch** (nothing in `run_engine.py` or `settings.py`):

```python
class WeatherSource:
    id = "weather"
    wants_location = True                       # receive the shared city/country/method
    defaults = {"enabled": True, "warn_mm": 2}  # your slice's defaults
```

### A config UI on the phone page (optional)

Add a `config_schema` and your controls render on the
[config page](https://zulqarnain-cc34.github.io/NoterPiper/) automatically — **no JS to
write**. Each entry is a field spec:

```python
    config_schema = [
        {"key": "enabled", "type": "toggle", "label": "Rain warnings"},
        {"key": "warn_mm", "type": "stepper", "label": "Warn above",
         "min": 0, "max": 20, "step": 1, "unit": "mm"},
    ]
```

| Key | Required | Notes |
|---|---|---|
| `key` | ✓ | the config key under your id |
| `type` | ✓ | `toggle` · `stepper` · `time` · `text` · `select` · `list` |
| `label` | ✓ | the control's name |
| `hint` | | a dim sub-label |
| `min` `max` `step` `unit` | | `stepper` only (`step` defaults to 1) |
| `options` | | `select` only — `["a","b"]` or `[{"value":"a","label":"A"}]` |
| `fields` | | `list` only — the per-row sub-fields (e.g. `label`+`date`); the value is an array of objects |

Then regenerate the committed schema and commit it alongside your code:

```bash
python scripts/gen_plugin_schema.py      # writes docs/plugins.schema.json
```

A CI drift-guard fails if you forget this step. For a **pip-installed** plugin the schema
must be regenerated with your plugin importable, so your repo that hosts the config page
runs the generator with its `plugins-requirements.txt` installed (see §10). Two of the
original built-in cards (prayer, habitica) predate both this mechanism and the custom-card
one below, and are still hand-built in `docs/page.js` — tracked as follow-up work, not a
pattern to copy (`ramadan` was migrated onto the custom-card mechanism, §5.5, as the first
of the three; see [`plugins/ramadan`](src/noterpiper/plugins/ramadan/) for that worked
example). Worked example for `config_schema` itself: [`plugins/dates`](src/noterpiper/plugins/dates/).

### §5.5 A custom card — when `config_schema` isn't enough

`config_schema` covers plain fields. If your plugin needs real UI — a live chart, a
drag-to-reorder list, anything reading a published repo Variable — ship your own card
instead: drop a `docs_card/card.js` next to your plugin's `__init__.py`:

```
src/noterpiper/plugins/<your_id>/
  __init__.py
  docs_card/
    card.js     # an ES module exporting mount(container, ctx)
```

```js
export const title = 'My Plugin';  // optional; defaults to id.capitalize()
export const ownTab = false;       // true for your own tab-bar entry + panel (see below)
export const icon = '<svg>…</svg>'; // optional raw SVG for the tab (ownTab only; a
                                     // generic dot if omitted)

export function mount(container, ctx) {
  // container: an empty <div>, already placed on the config page — render into it.
  // ctx.getConfig(key, fallback) / ctx.setConfig(key, value): bound to your plugin's
  //   config slice, autosaving through the same path as a config_schema control.
  // ctx.ghGetVar(name): read-only access to a published repo Variable.
  // ctx.dispatchWorkflow(file, inputs, btn): dispatch a GitHub Actions workflow (e.g. a
  //   "send now" / "test" button), disabling `btn` while in flight.
  // ctx.esc(str): the page's own HTML-escaping helper.
}
```

No `config_schema` needed alongside it — a custom card replaces it, not adds to it. By
default it renders inside the shared "extras" area, next to any other custom/schema
cards. Set `ownTab = true` for a real tab-bar entry + panel instead — useful when your
plugin is substantial enough to deserve its own section rather than sharing one with
everything else; optionally pair it with `color` (a CSS color) and `labelIcon` (a second,
white-filled SVG) to get the same colored-circle label icon the built-in tabs use. All of
a card's identity (title/ownTab/icon/color/labelIcon) lives in the JS module itself —
nothing to declare on the Python `Source` class.

An `ownTab` card has one timing rule worth understanding, not just trusting: its tab and
panel are built by JavaScript *after* the page loads, but the tab bar's swipe-left/right
gesture only ever looks at whichever `.tab` elements existed the one time it started up.
So the page deliberately waits for every `ownTab` card to be injected into the page
*before* that swipe code runs its one-time setup — get this order wrong (e.g. by reading
`.tab` elements too early) and swiping would silently skip your new tab.

```mermaid
sequenceDiagram
    participant Page as page.js (page load)
    participant Manifest as custom_cards.json
    participant Card as your card.js
    participant DOM as Tab bar + panels
    participant Swipe as Swipe/tab-restore setup

    Page->>Manifest: fetch the list of plugin ids with a card
    Manifest-->>Page: ["gym", "ramadan", ...]
    Page->>Card: import() each one
    Card-->>Page: title, ownTab, icon, mount()
    Page->>DOM: inject a <button class="tab"> + <div class="panel"><br/>for every ownTab:true card
    Note over Page,Swipe: only now does setup run —<br/>your tab is already in the DOM
    Page->>Swipe: run one-time setup (reads every .tab currently in the DOM)
```

Then regenerate, same idea as the schema:

```bash
python scripts/gen_custom_cards.py      # writes docs/custom_cards.json + docs/cards/<id>.js
```

A CI drift-guard fails if you forget this step too. Worked examples:
[`plugins/gym`](src/noterpiper/plugins/gym/) — a small plugin built specifically to prove
the mechanism end to end (generator → manifest → dynamic `import()` → mount →
save/reload round-trip), covered by both a Python unit test
([`tests/test_custom_cards.py`](tests/test_custom_cards.py)) and a browser test
([`e2e/config-page.test.mjs`](e2e/config-page.test.mjs)); and
[`plugins/ramadan`](src/noterpiper/plugins/ramadan/) — a real, pre-existing hand-built
card migrated onto `ownTab` with no UX change, the template to follow for `prayer` and
`habitica` next.

Talking to an external API? Keep it **read-only**, keep credentials in **secrets / `.env`**
(never printed or logged), and **respect the service's rate limits** (cache, back off on
`429`). See how the Habitica client does it: [`api.py`](src/noterpiper/api.py),
[`HABITICA-SCHEMA.md`](src/noterpiper/plugins/habitica/HABITICA-SCHEMA.md).

## 6. Channels — you don't touch them

You never deal with delivery. The engine fans your Notification out to **every enabled
channel** (ntfy, webhook, …). Want a new delivery target? That's a **Channel**, not a
Source — a separate small class with `send()` / `already_sent()` (see
[`channels/`](src/noterpiper/channels/)).

## 7. Test it

TDD. Your Source is pure (time comes in via `now`), so mock any API and assert on the
returned Notifications — see [`examples/plugin_template/test_example_source.py`](examples/plugin_template/test_example_source.py).

## 8. Shipping it — repo, not fork

Pick one of three, none of which touches the engine:

- **Pip package (the standard).** Keep it in **your own repo** that depends on `noterpiper`,
  and register your Source as an **entry point** — then anyone `pip install`s it and it
  **auto-registers** (the pytest `pytest11` model). In your plugin's `pyproject.toml`:

  ```toml
  [project.entry-points."noterpiper.plugins"]
  weather = "noterpiper_weather:WeatherSource"
  ```

  The deployer adds your package to the install step (`pip install noterpiper-weather`), and
  `discover_all` finds it via `importlib.metadata`. No code, no app, no engine changes.

- **Drop-in folder** (no packaging). Copy your plugin package into a deployment's
  `src/noterpiper/plugins/` (or add it as a `git submodule`); the `pkgutil` scan picks it up.
  Good for a quick personal plugin on the serverless/fork deployment.

- **Official plugin** → open a PR adding your folder under `src/noterpiper/plugins/`; it joins
  the curated core.

**Never fork the engine to add a plugin.** Forking is for running your own deployment, not for
authoring — forks can't be combined and drift from the core. Target the `Source` contract,
and the engine stays untouched.

## 9. Contract & compatibility (what you can rely on)

The `Source` contract — `id`, `check(now, config) → [Notification]`, plus optional `defaults`
and `wants_location` — is **stable within a major version.** NoterPiper follows
[SemVer](https://semver.org): a breaking change to the contract bumps the **major** version.

- **Pin it** in your plugin's dependencies: `noterpiper>=1,<2`.
- Check it at runtime if you like: `noterpiper.__version__` / `noterpiper.PLUGIN_API_MAJOR`.
- New *optional* fields (like `defaults` was) are **minor** — they never break an existing
  plugin, because the engine reads them with `getattr(..., default)`.

So a plugin written against `1.x` keeps working across every `1.x` engine release.

## 10. Make your plugin run in a serverless deployment

A pip plugin still needs to be **installed** where the engine runs. On the GitHub-Actions
deployment, a deployer lists their plugins in **`plugins-requirements.txt`** at the repo root;
the workflows `pip install -r` it before each run (skipped if the file is absent). So shipping
a plugin to a deployment is: add one line to that file.

Editing that file also triggers the **`Regenerate plugin config schema`** workflow
([`schema.yml`](.github/workflows/schema.yml)): it installs the listed plugins, runs the
generator, and commits `docs/plugins.schema.json` — so a pip plugin's controls reach the
phone config page with no local step. (You can also run it by hand from the Actions tab.)

---

That's the whole model: **one class, one contract, auto-discovered, delivered everywhere.**
If writing the plugin felt easy, the architecture did its job.
