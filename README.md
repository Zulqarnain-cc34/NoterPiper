<div align="center">

<img src="assets/logo.svg" width="104" alt="NoterPiper logo">

# NoterPiper

**A free, serverless notification engine — the right message, on your phone, at the right moment.**

![Stars](https://img.shields.io/github/stars/Zulqarnain-cc34/NoterPiper?style=flat&color=f59e0b&labelColor=1e293b)
![License](https://img.shields.io/badge/license-MIT-6366f1?labelColor=1e293b)
![Python](https://img.shields.io/badge/python-3.12-3776ab?labelColor=1e293b)
![Dependencies](https://img.shields.io/badge/dependencies-none-14b8a6?labelColor=1e293b)
![Serverless](https://img.shields.io/badge/serverless-✓-8b5cf6?labelColor=1e293b)

</div>

---

## Want your own?

This is a **template**, not a shared app — everyone runs their own private copy, with
their own settings and their own secrets. Nothing you set up ever touches the original.

Click **[Use this template](https://github.com/Zulqarnain-cc34/NoterPiper/generate)**
(top of this repo on GitHub) to get an independent copy under your own account, then
follow **[SETUP](SETUP.md)** — about 10 minutes, and it runs itself from then on.

---

## What it is, in one breath

NoterPiper quietly watches a few things for you and pings your phone when something's
due — starting with your **five daily prayers** and an optional **nightly Habitica
check-in**. It runs entirely on free services, needs no server, and is built so you can
add your own reminders (gym, water, anything) **without rewriting it**.

## How it works — the whole idea in one picture

<img src="assets/architecture.svg" alt="How NoterPiper works: sources → engine → channels → you">

**Think of it as a tireless assistant.** Every couple of minutes, it walks down a short
checklist and asks each helper one question — *"anything I should tell them right now?"*

- 🟡 **Sources** are the helpers — they decide **what** to tell you. The *prayer* source
  says "yes, Maghrib is due"; a *gym* source might say "nothing yet."
- 🟣 The **engine** is the assistant — it just **collects** the answers and makes sure
  you're never told the same thing twice.
- 🟢 **Channels** are the messengers — they decide **how** it reaches you: the ntfy app,
  Discord, Slack, email…

The trick that makes it an *engine*: the assistant never knows **what** a helper does or
**how** a messenger delivers — only *"ask"* and *"hand off."* That's why a brand-new
reminder, or a new app to receive on, slots in **without the engine changing at all.**

<img src="assets/analogy.svg" alt="The tireless assistant: helpers → the engine asks every 2 min → channels → you">

> If you understand that picture, you understand NoterPiper. Prayer and Habitica are just
> the first two helpers; ntfy and webhook are just the first two messengers.

## Read the docs in this order

| # | Doc | What you'll get |
|---|---|---|
| 1 | **README** (you're here) | The idea and the big picture |
| 2 | **[SETUP](SETUP.md)** | Get it running on your phone — about 10 minutes |
| 3 | **[PLUGINS](PLUGINS.md)** | The plugins & channels, and how to add your own |
| 4 | **[ARCHITECTURE](ARCHITECTURE.md)** | The engine in depth |
| 5 | **[DECISIONS](DECISIONS.md)** · **[SECURITY](SECURITY.md)** | The *why*, and what's safe |
| — | **[MOBILE-SETUP](MOBILE-SETUP.md)** *(optional)* | Wrap the phone page as a real, sideloadable Android app |

Each plugin also has its own short guide:
**[prayer](src/noterpiper/plugins/prayer/README.md)** · **[habitica](src/noterpiper/plugins/habitica/README.md)** · **[ramadan](src/noterpiper/plugins/ramadan/README.md)** · **[dates](src/noterpiper/plugins/dates/README.md)**.

## Community plugins

NoterPiper is an **engine with a plugin ecosystem** — anyone can write a plugin in their own
repo and `pip install` it (it auto-registers). To **write one**, see
**[PLUGIN-AUTHORING](PLUGIN-AUTHORING.md)** and copy
**[`examples/plugin_template/`](examples/plugin_template/)**. To **find or share** one, use the
GitHub topic **[`noterpiper-plugin`](https://github.com/topics/noterpiper-plugin)** — tag your
plugin repo with it, and it shows up for everyone.

## The ideas it's built on

A few well-worn software principles are what keep it simple — in plain words:

- **Decoupling (dependency inversion)** — the engine talks to *ideas* ("a source", "a
  channel"), never to Prayer or ntfy directly. The parts don't lean on each other.
- **Open to extend, closed to change** — add a plugin or channel without editing the engine.
- **Single responsibility** — each part has one job: a source decides *what*, the engine
  *routes*, a channel *delivers*.
- **Strategy** — channels are interchangeable delivery strategies; swap or add freely.
- **Plugin registry** — plugins are just a list the engine loops over.
- **Value object** — a *Notification* is plain, unchangeable data handed between the parts.

Together: **loose coupling, high cohesion** — self-contained pieces joined by thin glue.

## Get started

About ten minutes, once — then it runs itself.

### **→ Follow [SETUP](SETUP.md).**

## What it ships with

| Kind | Name | What it does |
|---|---|---|
| 🟡 Source | **prayer** | Rings for each of the five daily prayers |
| 🟡 Source | **habitica** *(optional)* | Evening "what's left" nudge + optional morning brief & weekly digest |
| 🟡 Source | **ramadan** *(optional)* | Suhoor & iftar reminders during Ramadan |
| 🟡 Source | **dates** *(optional)* | Birthdays / bills / expiries, reminded a few days ahead |
| 🟢 Channel | **ntfy** | Push to your phone |
| 🟢 Channel | **webhook** | POST to Discord, Slack, Home Assistant, any URL |

<div align="center"><sub>Built to run quietly for years. 🤲</sub></div>
