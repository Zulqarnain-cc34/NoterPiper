# 🏋️ Gym reminders

**A NoterPiper plugin — one daily nudge at a time you set.** *(optional, off by default)*

Also the **reference implementation of the custom-card extension point**: instead of
a `config_schema`, this plugin ships `docs_card/card.js`, which renders its own phone
config UI directly — no edits to `docs/page.js` or `docs/index.html`. See
[PLUGIN-AUTHORING.md](../../../../PLUGIN-AUTHORING.md) §5.5 for the full contract.

## Config

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Opt-in — off until you turn it on from the phone page |
| `time` | `"18:00"` | 24h local time the reminder fires |
