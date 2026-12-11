// Custom phone-page card for the `ramadan` plugin — its own dedicated tab (ownTab),
// migrated off the hand-wired markup that used to live in docs/index.html + page.js.
// See PLUGIN-AUTHORING.md §5.5.
export const ownTab = true;
export const color = 'var(--purple)';
// Flat icon for the tab bar — matches the original tab-ramadan button's SVG.
export const icon =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none">' +
  '<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" fill="var(--ink)"/></svg>';
// White version for the colored-circle panel label — matches the original panel's icon.
export const labelIcon =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none">' +
  '<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" fill="#fff" stroke="var(--ink)" stroke-width="1.8"/></svg>';

export function mount(container, ctx) {
  container.innerHTML =
    '<div class="row"><span class="rname">Suhoor &amp; iftar' +
    '<span class="hint ram-hint">reminders — only during Ramadan</span></span>' +
    '<div class="toggle"><div class="knob"></div></div></div>' +
    '<div class="ram-opts">' +
    '<div class="row"><span class="rname">Suhoor lead<span class="hint">minutes before Fajr</span></span>' +
    '<span class="spacer"></span><div class="stepper" data-key="suhoor_lead">' +
    '<button data-step="-5" aria-label="less">−</button>' +
    '<div class="val"><span class="n"></span><small>min</small></div>' +
    '<button data-step="5" aria-label="more">+</button></div></div>' +
    '<div class="row"><span class="rname">Iftar lead' +
    '<span class="hint">minutes before Maghrib (0 = at Maghrib)</span></span>' +
    '<span class="spacer"></span><div class="stepper" data-key="iftar_lead">' +
    '<button data-step="-5" aria-label="less">−</button>' +
    '<div class="val"><span class="n"></span><small>min</small></div>' +
    '<button data-step="5" aria-label="more">+</button></div></div>' +
    '<div class="row"><span class="rname">Test now' +
    '<span class="hint">preview today\'s Fajr &amp; Maghrib — any day</span></span>' +
    '<span class="spacer"></span><button class="sendnow" id="ramTest">Test</button></div>' +
    '</div>';

  const toggle = container.querySelector('.toggle');
  const opts = container.querySelector('.ram-opts');
  const testBtn = container.querySelector('#ramTest');

  const paintToggle = () => {
    const enabled = ctx.getConfig('enabled', true);
    toggle.classList.toggle('off', !enabled);
    opts.style.display = enabled ? 'block' : 'none';
  };
  toggle.onclick = () => {
    ctx.setConfig('enabled', !ctx.getConfig('enabled', true));
    paintToggle();
  };
  paintToggle();

  const DEFAULTS = { suhoor_lead: 45, iftar_lead: 0 };
  for (const stepper of container.querySelectorAll('.stepper')) {
    const key = stepper.dataset.key;
    const valEl = stepper.querySelector('.n');
    valEl.textContent = ctx.getConfig(key, DEFAULTS[key]);
    stepper.onclick = (e) => {
      const step = e.target.dataset.step;
      if (!step) return;
      const next = Math.min(
        120,
        Math.max(0, ctx.getConfig(key, DEFAULTS[key]) + parseInt(step, 10)),
      );
      ctx.setConfig(key, next);
      valEl.textContent = next;
    };
  }

  testBtn.onclick = () => ctx.dispatchWorkflow('ramadan.yml', null, testBtn);
}
