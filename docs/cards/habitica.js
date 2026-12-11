// Custom phone-page card for the `habitica` plugin — its own dedicated tab (ownTab),
// migrated off the hand-wired markup that used to live in docs/index.html + page.js.
// See PLUGIN-AUTHORING.md §5.5.
export const ownTab = true;
export const color = 'var(--green,#1FA86B)';
// Flat icon for the tab bar — matches the original tab-nudge button's SVG.
export const icon =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none">' +
  '<path d="M12 2c2 3-2 4-2 7a4 4 0 008 0c0-2-1-3-1-3s1 4-2 4-1-3 1-5c2-2 0-5-4-3z" fill="var(--ink)"/></svg>';
// White version for the colored-circle panel label — matches the original panel's icon.
export const labelIcon =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none">' +
  '<path d="M12 2c2 3-2 4-2 7a4 4 0 008 0c0-2-1-3-1-3s1 4-2 4-1-3 1-5c2-2 0-5-4-3z" fill="#fff" stroke="var(--ink)" stroke-width="1.6"/></svg>';

// half-hour <option>s in [from, to] — same algorithm as the old renderMethods(), now
// duplicated here since the card is self-contained and no longer shares the static
// DOM's <select>s with docs/page.js.
function slots(from, to) {
  let out = '';
  for (let h = from; h <= to; h++)
    for (const m of ['00', '30'])
      out += `<option value="${String(h).padStart(2, '0')}:${m}">${String(h).padStart(2, '0')}:${m}</option>`;
  return out;
}
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// "deen, Quran" → ["deen", "quran"] · empty/blank → null (no filtering). Mirrors
// the engine's tag-whitelist normalization (_parse_whitelist in
// src/noterpiper/plugins/habitica/__init__.py) — duplicated here because toConfig()
// no longer parses this field; the card is the only place left that can, now that
// habitica flows through the generic `ext` round-trip.
function parseWhitelist(text) {
  const names = String(text || '')
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  return names.length ? names : null;
}

export function mount(container, ctx) {
  // mount() reruns on every applyState() repaint (including right after an autosave
  // completes), unconditionally rebuilding innerHTML — without this, typing into the
  // whitelist input past the 1200ms autosave debounce would get the field wiped (value
  // reformatted, cursor and focus lost) mid-sentence. Capture it before the rebuild and
  // restore it after, same idea as the old hand-wired page's
  // `if (document.activeElement !== g('nudgeWhitelist'))` guard.
  const active = document.activeElement;
  const focusedWhitelist =
    active && container.contains(active) && active.classList.contains('h-whitelist')
      ? { value: active.value, start: active.selectionStart, end: active.selectionEnd }
      : null;

  container.innerHTML =
    '<div class="row"><span class="rname">Time<span class="hint">end-of-day check</span></span><span class="spacer"></span>' +
    `<select class="timesel h-time">${slots(18, 23)}</select></div>` +
    '<div class="row"><span class="rname">Habitica nudge<span class="hint">optional</span></span>' +
    '<div class="toggle h-enabled"><div class="knob"></div></div></div>' +
    '<div class="h-opts">' +
    '<div class="row"><span class="rname">At-risk streak<span class="hint">flag streaks this long if unticked</span></span><span class="spacer"></span>' +
    '<div class="stepper h-streak">' +
    '<button data-step="-1" aria-label="fewer days">−</button>' +
    '<div class="val"><span class="n"></span><small>days</small></div>' +
    '<button data-step="1" aria-label="more days">+</button></div></div>' +
    '<div class="row"><span class="rname">Include in nudge<span class="hint">tap to toggle each type · overdue to-dos always show</span></span>' +
    '<div class="chip-row">' +
    '<button class="chip" data-key="notify_dailies" type="button">Dailies</button>' +
    '<button class="chip" data-key="notify_habits" type="button">Habits</button>' +
    '<button class="chip" data-key="notify_todos" type="button">To-dos</button>' +
    '</div></div>' +
    '<div class="row"><span class="rname">Tag whitelist<span class="hint">only these tags · empty = all</span></span><span class="spacer"></span>' +
    '<input class="text h-whitelist" placeholder="all tags" autocapitalize="off" autocorrect="off" spellcheck="false"></div>' +
    '<div class="row"><span class="rname">Morning briefing<span class="hint">counts-only heads-up</span></span>' +
    '<div class="toggle h-morning-enabled"><div class="knob"></div></div></div>' +
    '<div class="row h-morning-row"><span class="rname">Morning time</span><span class="spacer"></span>' +
    `<select class="h-morning-time">${slots(4, 11)}</select></div>` +
    '<div class="row"><span class="rname">Weekly digest<span class="hint">stats once a week</span></span>' +
    '<div class="toggle h-weekly-enabled"><div class="knob"></div></div></div>' +
    '<div class="row h-weekly-day-row"><span class="rname">Weekly day</span><span class="spacer"></span>' +
    `<select class="h-weekly-day">${WEEKDAYS.map((d) => `<option value="${d}">${d}</option>`).join('')}</select></div>` +
    '<div class="row h-weekly-time-row"><span class="rname">Weekly time</span><span class="spacer"></span>' +
    `<select class="h-weekly-time">${slots(8, 22)}</select></div>` +
    '<div class="sendblock">' +
    '<div class="stitle">Send now</div>' +
    '<div class="shint">push a nudge to my phone immediately</div>' +
    '<div class="sendrow">' +
    '<button class="sendnow h-send-evening"><span class="e">🌙</span>Evening</button>' +
    '<button class="sendnow h-send-morning"><span class="e">🌅</span>Morning</button>' +
    '<button class="sendnow h-send-weekly"><span class="e">📊</span>Weekly</button>' +
    '</div></div>' +
    '</div>';

  const q = (sel) => container.querySelector(sel);

  // ── Time ──
  const timeSel = q('.h-time');
  timeSel.value = ctx.getConfig('time', '21:30');
  timeSel.onchange = () => ctx.setConfig('time', timeSel.value);

  // ── Habitica nudge toggle — gates the whole options block below ──
  const enabledToggle = q('.h-enabled');
  const opts = q('.h-opts');
  const paintEnabled = () => {
    const enabled = ctx.getConfig('enabled', true);
    enabledToggle.classList.toggle('off', !enabled);
    opts.style.display = enabled ? 'block' : 'none';
  };
  enabledToggle.onclick = () => {
    ctx.setConfig('enabled', !ctx.getConfig('enabled', true));
    paintEnabled();
  };
  paintEnabled();

  // ── At-risk streak stepper ──
  const streak = q('.h-streak');
  const streakVal = streak.querySelector('.n');
  streakVal.textContent = ctx.getConfig('streak_risk', 7);
  streak.onclick = (e) => {
    const step = e.target.dataset.step;
    if (!step) return;
    const next = Math.min(60, Math.max(1, ctx.getConfig('streak_risk', 7) + parseInt(step, 10)));
    ctx.setConfig('streak_risk', next);
    streakVal.textContent = next;
  };

  // ── Include-in-nudge chips — each toggles its own `.off` class independently ──
  for (const chip of container.querySelectorAll('.chip')) {
    const key = chip.dataset.key;
    chip.classList.toggle('off', !ctx.getConfig(key, true));
    chip.onclick = () => {
      const next = !ctx.getConfig(key, true);
      ctx.setConfig(key, next);
      chip.classList.toggle('off', !next);
    };
  }

  // ── Tag whitelist — parse to a lowercase-trimmed array (or null) before saving ──
  const whitelist = q('.h-whitelist');
  // tag_whitelist is documented (and accepted by the engine) as either a list or a
  // comma-separated string — a saved string must not reach .join(), which strings lack.
  const savedWhitelist = ctx.getConfig('tag_whitelist', null);
  whitelist.value = Array.isArray(savedWhitelist)
    ? savedWhitelist.join(', ')
    : savedWhitelist || '';
  whitelist.oninput = () => {
    ctx.setConfig('tag_whitelist', parseWhitelist(whitelist.value));
  };
  if (focusedWhitelist) {
    // Restore the in-progress (possibly not-yet-comma-normalized) text verbatim, not
    // the just-painted join(', ') of the parsed array, then put the cursor back where
    // it was and refocus — otherwise a mid-typing remount drops the keyboard on a phone.
    whitelist.value = focusedWhitelist.value;
    whitelist.focus();
    whitelist.setSelectionRange(focusedWhitelist.start, focusedWhitelist.end);
  }

  // ── Morning briefing — stored as a whole sub-object ──
  const MORNING_DEFAULT = { enabled: false, time: '06:00' };
  const morningToggle = q('.h-morning-enabled');
  const morningRow = q('.h-morning-row');
  const morningTime = q('.h-morning-time');
  const paintMorning = () => {
    const morning = ctx.getConfig('morning', MORNING_DEFAULT);
    morningToggle.classList.toggle('off', !morning.enabled);
    morningRow.style.display = morning.enabled ? '' : 'none';
    morningTime.value = morning.time || MORNING_DEFAULT.time;
  };
  morningToggle.onclick = () => {
    const morning = ctx.getConfig('morning', MORNING_DEFAULT);
    ctx.setConfig('morning', { ...morning, enabled: !morning.enabled });
    paintMorning();
  };
  morningTime.onchange = () => {
    const morning = ctx.getConfig('morning', MORNING_DEFAULT);
    ctx.setConfig('morning', { ...morning, time: morningTime.value });
  };
  paintMorning();

  // ── Weekly digest — stored as a whole sub-object ──
  const WEEKLY_DEFAULT = { enabled: false, day: 'Sunday', time: '19:00' };
  const weeklyToggle = q('.h-weekly-enabled');
  const weeklyDayRow = q('.h-weekly-day-row');
  const weeklyTimeRow = q('.h-weekly-time-row');
  const weeklyDay = q('.h-weekly-day');
  const weeklyTime = q('.h-weekly-time');
  const paintWeekly = () => {
    const weekly = ctx.getConfig('weekly', WEEKLY_DEFAULT);
    weeklyToggle.classList.toggle('off', !weekly.enabled);
    weeklyDayRow.style.display = weekly.enabled ? '' : 'none';
    weeklyTimeRow.style.display = weekly.enabled ? '' : 'none';
    weeklyDay.value = weekly.day || WEEKLY_DEFAULT.day;
    weeklyTime.value = weekly.time || WEEKLY_DEFAULT.time;
  };
  weeklyToggle.onclick = () => {
    const weekly = ctx.getConfig('weekly', WEEKLY_DEFAULT);
    ctx.setConfig('weekly', { ...weekly, enabled: !weekly.enabled });
    paintWeekly();
  };
  weeklyDay.onchange = () => {
    const weekly = ctx.getConfig('weekly', WEEKLY_DEFAULT);
    ctx.setConfig('weekly', { ...weekly, day: weeklyDay.value });
  };
  weeklyTime.onchange = () => {
    const weekly = ctx.getConfig('weekly', WEEKLY_DEFAULT);
    ctx.setConfig('weekly', { ...weekly, time: weeklyTime.value });
  };
  paintWeekly();

  // ── Send now ──
  const sendEvening = q('.h-send-evening');
  const sendMorning = q('.h-send-morning');
  const sendWeekly = q('.h-send-weekly');
  sendEvening.onclick = () => ctx.dispatchWorkflow('notify.yml', { kind: 'evening' }, sendEvening);
  sendMorning.onclick = () => ctx.dispatchWorkflow('notify.yml', { kind: 'morning' }, sendMorning);
  sendWeekly.onclick = () => ctx.dispatchWorkflow('notify.yml', { kind: 'weekly' }, sendWeekly);
}
