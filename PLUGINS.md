# Plugins & Channels

NoterPiper is a small **engine** with two kinds of plug-in parts:

- **Sources** (plugins) decide *what* to notify, and *when*.
- **Channels** decide *how* to deliver.

The engine asks every source "anything due now?", then fans each notification out to
every channel. It depends only on the `Source` and `Channel` *interfaces* — so you add
a new reminder type or a new delivery method **without touching the engine**. Sources
are **auto-discovered** (dropped into `src/noterpiper/plugins/`, or `pip install`ed
with a `noterpiper.plugins` entry point) — there is no list to edit.

```mermaid
flowchart LR
    s["Sources (plugins)<br/>decide WHAT to send<br/>auto-discovered — yours too"]
    e["The engine<br/>asks each source<br/>'anything due now?'<br/>dedupe · fan out"]
    c["Channels<br/>decide HOW to deliver<br/>• ntfy&nbsp;&nbsp;• webhook"]
    p["Your phone /<br/>Discord / email …"]
    s --> e --> c --> p
```

---

## What ships today

| Kind | Name | What it does | Docs |
|---|---|---|---|
| Source | **prayer** | Rings for each of the five daily prayers | [readme](src/noterpiper/plugins/prayer/README.md) |
| Source | **habitica** | Optional evening nudge + morning brief & weekly digest | [readme](src/noterpiper/plugins/habitica/README.md) |
| Source | **ramadan** | Suhoor/iftar extras during Ramadan | [readme](src/noterpiper/plugins/ramadan/README.md) |
| Source | **dates** | Generic reminders for any date you list (birthdays, etc.) — reference plugin for the config-schema UI | [readme](src/noterpiper/plugins/dates/README.md) |
| Source | **gym** | One daily nudge at a time you set — off by default; reference plugin for the custom-card UI | [readme](src/noterpiper/plugins/gym/README.md) |
| Channel | **ntfy** | Push to an ntfy topic (dedups via its cache) | [readme](src/noterpiper/channels/README.md) |
| Channel | **webhook** | POST to any URL — Discord, Slack, Home Assistant, … | [readme](src/noterpiper/channels/README.md) |

---

## The two contracts

Everything a plug-in author touches is three tiny types in `noterpiper.engine`:

```python
@dataclass(frozen=True)
class Notification:          # the thing to deliver
    title: str; body: str
    priority: str = "default"; tags: tuple[str, ...] = (); dedup_key: str | None = None

class Source(Protocol):      # a plugin
    id: str
    def check(self, now, config) -> list[Notification]: ...

class Channel(Protocol):     # a delivery method
    def send(self, notification) -> None: ...
    def already_sent(self, dedup_key, now) -> bool: ...   # best-effort; False if you can't check
```

---

## Write a source (a new reminder type)

**See [PLUGIN-AUTHORING.md](PLUGIN-AUTHORING.md)** — the full, authoritative guide
(contract, config, the optional config-schema UI, packaging, compatibility promise).
It's kept here in one place deliberately, so this page and that one can't drift apart
the way this page and `ARCHITECTURE.md` once did.

The shape, in brief: one class with `id` + `check(now, config)`, dropped into
`src/noterpiper/plugins/<your_id>/`. No registration step — `engine/registry.py`
auto-discovers it the moment the folder exists.

---

## Write a channel (a new delivery method)

```python
# src/noterpiper/channels/telegram.py
from .. import net
class TelegramChannel:
    def __init__(self, token, chat_id): ...
    def send(self, notification):
        net.request(f"https://api.telegram.org/bot{self.token}/sendMessage",
                    data=..., headers={"Content-Type": "application/json"})
    def already_sent(self, dedup_key, now):
        return False                              # no cache → best-effort
```

Add it to the `channels` list in `run_engine.py` (usually gated on its secret being set).
Each notification then also goes there.

---

## How it all runs

`scripts/run_engine.py` (triggered every ~2 min) loads settings, builds each plug-in's
config slice, and runs `Engine(channels, sources).run(now, config)`. Failures are
isolated at every level — one source or channel breaking never stops the others. See
[ARCHITECTURE.md](ARCHITECTURE.md) for the full picture.
