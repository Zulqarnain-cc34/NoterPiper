# Setup — the engine

About 10 minutes, once. Then it runs itself.

This sets up the **engine** — a way to reach your phone (a channel) and the trigger
that runs it. Once that's live, you **turn on the reminders you want** (the plugins) —
each has its own short setup. You never touch the engine again.

---

## 1 · A channel — how notifications reach you

The engine needs at least one **channel** (a delivery method). The simplest is **ntfy**
(free push to your phone); you can add more (Discord, Slack, …) anytime.

### **→ Set one up from the [channels guide](src/noterpiper/channels/README.md).**

(ntfy takes two minutes — install the app and add the `NTFY_TOPIC` secret. The guide
has the exact steps for ntfy and for the webhook channel.)

---

## 2 · The trigger — run the engine every ~2 minutes

GitHub won't start a frequent schedule reliably on its own, so a tiny free service
presses the button for you — **once**. This single trigger runs the whole engine,
which is what actually drives *every* plugin you turn on in step 3 (prayer, Habitica,
ramadan, …) on the same ~5-minute loop. You only ever do this step once, no matter how
many plugins you turn on later.

1. **Enable + test** — open the **Actions** tab → enable workflows if asked → run the
   **Prayer Reminders** workflow once (its name is historical — it's the engine's
   heartbeat for everything, not just prayer) → confirm the run log finishes without
   errors.
2. **Make a GitHub token** — *Settings → Developer settings → Fine-grained tokens →
   Generate new token*. Repository access: **only this repo**. Permissions:
   **Actions → Read and write**. Copy it (this is `<your token>` below). This token is
   only for cron-job.org — it's separate from the one you'll make in the optional phone
   page section below, which needs broader permissions.
3. **Sign up at [cron-job.org](https://cron-job.org)** — free, no card.
4. **Create a cronjob:**

   | Field | Value |
   |---|---|
   | URL | `https://api.github.com/repos/<you>/<your-repo-name>/actions/workflows/prayers.yml/dispatches` |
   | Schedule | every **2 minutes** |
   | Request method | `POST` |
   | Request body | `{"ref":"main"}` |

   `<your-repo-name>` is whatever you named it when you clicked **Use this template** —
   it's **not** necessarily `noterpiper`. Check your repo's URL bar if you're unsure.

   **Headers** (four):

   | Key | Value |
   |---|---|
   | `Authorization` | `Bearer <your token>` |
   | `Accept` | `application/vnd.github+json` |
   | `X-GitHub-Api-Version` | `2022-11-28` |
   | `Content-Type` | `application/json` |

5. Save. Within a couple of minutes the **Actions** tab shows the engine running on
   its own. ✅

The engine is now live. It just won't say anything until you turn on a plugin ↓

> **Why don't Habitica or Ramadan need their own cron-job.org entry?** They don't have
> a schedule of their own — open `.github/workflows/notify.yml` or `ramadan.yml` and
> you'll see only `workflow_dispatch`, no `cron`. Those files are just the phone page's
> manual "send now" test buttons. The *scheduled* version of every plugin — including
> Habitica's nightly nudge and Ramadan's suhoor/iftar reminders — rides the one engine
> run you just wired up above.

---

## 3 · Turn on the reminders you want

Each plugin has its own short, self-contained setup:

- 🕌 **Prayer reminders** → **[plugins/prayer](src/noterpiper/plugins/prayer/README.md)**
  (your city, method, and timings)
- 🌙 **Habitica nightly nudge** *(optional)* → **[plugins/habitica](src/noterpiper/plugins/habitica/README.md)**
  (two API-token secrets + the nudge time)

Want a new kind of reminder (gym, water, …)? See **[PLUGINS](PLUGINS.md)** — it's one small file.

---

## Optional · Edit settings from your phone

A small page lets you change your settings from your phone instead of GitHub's file editor:

1. **Make the repo public** — *Settings → General → Change visibility → Public*. (Your
   secrets stay private; only `config.json` — your settings — becomes visible.)
2. **Turn on Pages** — *Settings → Pages → Source: Deploy from a branch → `main` / `/docs`*.
   Your page appears at `https://<you>.github.io/noterpiper/`.
3. **Token** — make a **new, separate** fine-grained token on this repo (don't reuse the
   cron-job.org token from §2 above — it only has Actions access and will fail here) with
   **Contents + Actions + Variables → Read and write**. (The page saves your offsets to
   `config.json`, and your **location** to the private repo Variables — so your city
   stays off the public file, but the app still shows and edits it.)
4. **Install** — open the Pages URL on your phone → **⚙ Connect to GitHub** → paste the
   token → Save. Then your browser's menu → **Add to Home Screen**.

Want a real Android app (its own icon, no browser address bar) instead of just
a home-screen shortcut? See **[MOBILE-SETUP](MOBILE-SETUP.md)** — same page,
wrapped, ~20 minutes, sideload only.
