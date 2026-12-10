# Mobile setup — a real, installable Android app

About 20 minutes, once. Everything after this is just `git push` — the app
updates itself with zero rebuild for almost everything you'll ever change.

This turns the phone config page — already a working PWA, installable via
"Add to Home Screen" — into a **Trusted Web Activity (TWA)**: a real Android
app, with its own icon, that launches full-screen with no browser address
bar. It's not a rewrite — it's the exact same page, wrapped. Sideload only
(no Play Store, no review, no fee).

**Requires a machine with admin/sudo rights** (to install a JDK) and, at the
end, your phone connected or reachable to transfer one file to.

---

## 1 · One-time machine prep

Install a JDK (17 or newer) and Google's `bubblewrap` CLI, which drives the
whole build:

```bash
npm install -g @bubblewrap/cli
```

(`bubblewrap` needs a JDK on your `PATH` for `keytool`/`jarsigner` — if you
don't already have one, install Temurin 17 or your OS's `openjdk` package
first. The first `bubblewrap init` run below also offers to download its own
bundled Android SDK if it doesn't find one — accept that; it saves installing
Android Studio.)

---

## 2 · The root Pages repo — already done for you

Android checks whether your app is really allowed to represent your site at
`https://<you>.github.io/.well-known/assetlinks.json` — note this is your
GitHub Pages **account root**, not inside the NoterPiper repo's own path.
Without this file, the app still works, but silently falls back to showing
a browser address bar — which defeats the point.

**This repo and file already exist**:
[`Zulqarnain-cc34.github.io`](https://github.com/Zulqarnain-cc34/Zulqarnain-cc34.github.io),
serving `https://zulqarnain-cc34.github.io/.well-known/assetlinks.json`
(confirmed live — currently `[]`, a placeholder). You'll fill in its real
content in step 4, once your keystore exists.

*(If you ever fork this onto a different GitHub account, you'll need your
own `<you>.github.io` repo with the same `.well-known/assetlinks.json` +
`.nojekyll` files — Jekyll, GitHub Pages' default build, otherwise excludes
dotfolders like `.well-known` and 404s the file regardless of its content.)*

---

## 3 · Generate the app + its signing keystore

```bash
bubblewrap init \
  --manifest=https://zulqarnain-cc34.github.io/NoterPiper/manifest.webmanifest \
  --directory=android
```

This asks a few questions (package name — e.g. `com.zulqarnaincc34.noterpiper`;
app display name) and then offers to generate a new signing keystore —
**say yes**, choose a strong password, and **save that password somewhere
safe** (a password manager). There's no Play App Signing safety net here: if
you ever lose this keystore, you can never sign an update under the same app
identity again — you'd have to uninstall and reinstall as a "new" app. (Low
stakes here specifically, since nothing lives in the app itself — all your
real data is already in this GitHub repo — but still worth keeping.)

The keystore and `key.properties` it creates are already covered by this
repo's `.gitignore` — they must never be committed.

---

## 4 · Fill in assetlinks.json

Get your keystore's certificate fingerprint:

```bash
keytool -list -v -keystore android/android.keystore -alias android
```

Copy the `SHA256:` line (keep the colons, they matter). Then, in the
`Zulqarnain-cc34.github.io` repo, replace `.well-known/assetlinks.json`'s
content with:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.zulqarnaincc34.noterpiper",
    "sha256_cert_fingerprints": ["AA:BB:CC:...your real fingerprint...:FF"]
  }
}]
```

Push it, and give GitHub Pages a minute to rebuild
(`curl https://zulqarnain-cc34.github.io/.well-known/assetlinks.json` should
echo it back, not 404).

---

## 5 · Build the APK

```bash
bubblewrap build
```

This produces `app-release-signed.apk` — **that's the file to install.**
(It also produces a `.aab`; that's Play-Store-only format and can be
ignored here.)

---

## 6 · Install it on your phone

Either:
- **USB + adb**: `adb install app-release-signed.apk`, or
- **Copy the file to your phone** (any way you like) and open it — Android
  will ask to enable "install unknown apps" for whichever app opened it
  (your file manager, Drive, etc.) — allow it just for that app.

**Verify it worked**: open the installed NoterPiper icon. If you see **no
address bar** at the top, the Digital Asset Link checked out and you have a
real app. If you *do* see one, re-check step 4 — the fingerprint or package
name in `assetlinks.json` doesn't match what's actually signed in the APK.

---

## What needs a rebuild later, and what doesn't

- **Free, zero-rebuild**: literally everything about the page itself —
  content, styling, logic in `docs/index.html`/`page.js`/`app.js`. The app
  just loads the live URL, so a normal `git push` updates it the next time
  it's opened. This is the whole point.
- **Needs `bubblewrap update && bubblewrap build` + manual reinstall**: only
  things Bubblewrap baked in at generation time from
  `docs/manifest.webmanifest` — the app's display name, icon, theme/
  background color, or its `start_url`/`scope`. There's no auto-update
  channel for a sideloaded APK, so a manual reinstall is the reliable path
  (some of this self-heals in recent Chrome versions, but don't rely on that
  across devices).
