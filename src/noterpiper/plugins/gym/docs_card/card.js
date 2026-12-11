// Custom phone-page card for the `gym` plugin — the reference implementation of the
// custom-card extension point (see PLUGIN-AUTHORING.md §5.5). `page.js` loads this
// file as `docs/cards/gym.js` (copied there by `scripts/gen_custom_cards.py`) and
// mounts it once per page load/repaint. No other app file changes.
//
// Contract: a card module exports `mount(container, ctx)`, plus optionally:
//   title   — the card/tab heading (default: the plugin id, capitalized)
//   ownTab  — true to get a real tab-bar entry + panel instead of sharing the
//             generic "extras" area (default: false)
//   icon    — raw <svg> markup for the tab (ownTab only; a generic dot if omitted)
//
// mount(container, ctx):
//   container — an empty <div> already placed on the page; render into it directly.
//   ctx.getConfig(key, fallback) — read state.ext.gym[key], or fallback if unset.
//   ctx.setConfig(key, value)    — write it and trigger the existing autosave.
//   ctx.ghGetVar(name)           — read-only access to a published repo Variable.
//   ctx.esc(str)                 — the app's own HTML-escaping helper.
// Return value is ignored; there's no unmount hook in v1 (cards live for the page's
// whole lifetime).
export const ownTab = true; // demonstrates a plugin-owned tab, not just a shared card

export function mount(container, ctx) {
  container.innerHTML =
    '<div class="row"><span class="rname">Remind me<span class="hint">once a day, at the time below</span></span>' +
    '<div class="toggle"><div class="knob"></div></div></div>' +
    '<div class="row"><span class="rname">Time</span><span class="spacer"></span>' +
    '<input type="time" class="text"></div>';

  const toggle = container.querySelector('.toggle');
  const time = container.querySelector('input[type=time]');

  const paintToggle = () => toggle.classList.toggle('off', !ctx.getConfig('enabled', false));
  toggle.onclick = () => {
    ctx.setConfig('enabled', !ctx.getConfig('enabled', false));
    paintToggle();
  };
  paintToggle();

  time.value = ctx.getConfig('time', '18:00');
  time.onchange = () => ctx.setConfig('time', time.value);
}
