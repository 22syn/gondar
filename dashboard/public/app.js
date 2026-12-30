/**
 * GONDAR Dashboard — app.js
 * Vanilla JS, no framework. RTL Hebrew UI, XSHEVA design system.
 * Depends on: Chart.js (CDN), styles.css
 */

'use strict';

/* ─── Constants ──────────────────────────────────────────────────────────── */

/**
 * Signal names, in the order the filter chips show them. One Hebrew name per signal,
 * used on every screen; `code` is the name the explainer and the scan code use.
 *
 * `cls` encodes BACKTESTED QUALITY, not signal category (see
 * docs/plans/dashboard-color-semantics-audit.md). Breakout is documented in the
 * explainer as negative-edge, so it is 'weak'. It colours the dot before the name.
 */
const SIGNAL_META = {
  setupFull:     { label: 'כל התנאים מתקיימים', code: 'Stage 2 Full',   cls: 'strong' },
  setupClose:    { label: 'כמעט כל התנאים',     code: 'Stage 2 Close',  cls: 'strong' },
  setupRecovery: { label: 'יציאה מירידה',       code: 'Setup Recovery', cls: 'strong' },
  pullback:      { label: 'תיקון במגמת עלייה',  code: 'Pullback',       cls: 'strong' },
  creep:         { label: 'עלייה מדורגת',       code: 'Stairstep',      cls: 'strong' },
  highVolume:    { label: 'נפח חריג',           code: 'High Volume',    cls: 'moderate' },
  breakout:      { label: 'פריצה',              code: 'Breakout',       cls: 'weak' },
  nearBreakout:  { label: 'קרובה לפריצה',       code: 'Near Breakout',  cls: 'low' },
  nearHighVol:   { label: 'קרובה לנפח חריג',    code: 'Near High Vol',  cls: 'low' },
  nearPullback:  { label: 'קרובה לתיקון',       code: 'Near Pullback',  cls: 'low' },
};

/** Filter value that means "every near-* kind"; they share one chip. */
const NEAR_FILTER = 'near';

/**
 * Render a Material Symbols Outlined icon.
 * @param {string} name - ligature name, e.g. 'trending_up'
 * @param {string} [extraCls]
 * @returns {string}
 */
function iconHTML(name, extraCls) {
  const cls = extraCls ? `material-symbols-outlined ${extraCls}` : 'material-symbols-outlined';
  return `<span class="${cls}" aria-hidden="true">${name}</span>`;
}

/**
 * RS tiers that earn a flame. 90 keeps the single flame it always had; 95 is
 * the top tier and gets two. Display only — it ranks and filters nothing.
 *
 * Why 95: in the 3-year RS-score study the edge sits almost entirely at the top
 * — RS 95+ beat the watchlist in 97% of entry months at 126 days, while 80-89
 * was close to flat and 90-94 much weaker — and the gradient holds inside the
 * dashboard's own signal rows. It is still not an entry signal on its own: in
 * June 2026 it was the worst-hit tier (see the momentum-crash note in the
 * explainer).
 */
const RS_FLAME_MIN = 90;
const RS_TOP_MIN = 95;

/** Flame marker for an RS value: none below 90, one from 90, two from 95. */
function rsFlameHTML(rs) {
  if (rs == null || rs < RS_FLAME_MIN) return '';
  const flame = iconHTML('local_fire_department', 'rs-flame');
  return rs >= RS_TOP_MIN ? flame + flame : flame;
}

/**
 * TradingView exchange tag → SVR ticker suffix. Used to resolve a watchlist
 * entry (exchange-stripped, e.g. {ticker:'NICE', exchange:'TASE'}) back to the
 * D1 ticker ('NICE.TA') — a plain base match alone would confuse the TASE NICE
 * with the US NICE. EURONEXT is deliberately absent: it maps to both .PA and
 * .AS, so those fall through to the suffix-agnostic fallback.
 */
const EXCHANGE_SUFFIX = {
  TASE: '.TA', XETR: '.DE', SIX: '.SW', LSE: '.L', MIL: '.MI',
  VIE: '.VI', TWSE: '.TW', KRX: '.KS', BMFBOVESPA: '.SA', BME: '.MC',
};

const REGION_LABELS = { US: 'ארה"ב', TASE: 'תל אביב', Foreign: 'שאר העולם' };
const regionLabel = (region) => REGION_LABELS[region] || region || '—';

/** Approximate Weinstein stage. Stage 4 is spelled out everywhere: a volume or pullback signal there is not a buy signal. */
const STAGE_LABELS = { 1: 'בסיס', 2: 'מגמת עלייה', 3: 'ראש שוק', 4: 'מגמת ירידה' };
function stageHTML(stage) {
  if (stage == null) return '—';
  const cls = stage === 4 ? 'num-down' : stage === 2 ? 'num-up' : '';
  return `<span class="${cls}">${STAGE_LABELS[stage] ?? Number(stage)}</span>`;
}

/** Daily event tags. A buy-side tag inside a stage-4 downtrend is greyed and says so. */
const TAG_LABELS = {
  reclaim21: ['חזר מעל ממוצע 21', 'buy'], reclaim50: ['חזר מעל ממוצע 50', 'buy'],
  lost21: ['שבר ממוצע 21', 'sell'], lost50: ['שבר ממוצע 50', 'sell'],
  pocketPivot: ['יום קנייה חזק', 'buy'], distribution: ['מכירות ליד השיא', 'sell'],
};
function tagList(r) {
  return String(r.tech_tags || '').split(',').filter((t) => Object.hasOwn(TAG_LABELS, t));
}
function tagHTML(t, r) {
  const [label, side] = TAG_LABELS[t];
  if (side === 'sell') return `<span class="num-down">${label}</span>`;
  return r.w_stage === 4 ? `<span class="is-muted" title="במגמת ירידה זה לא אות קנייה">${label}</span>` : `<span>${label}</span>`;
}

/** Table columns: [key, label, code shown under it, only with "all columns"]. */
const COLS = [
  ['ticker',    'מניה'],
  ['signals',   'איתות'],
  ['rs',        'חוזק מול השוק', 'RS'],
  ['rvol',      'נפח מול הרגיל', 'RVOL'],
  ['ath_pct',   'מרחק מהשיא השנתי'],
  ['day_pct',   'היום'],
  ['score',     'ציון'],
  ['avwap_ath_pct', 'מול מחיר קנייה ממוצע', 'AVWAP', true],
  ['wr14',      'מיקום בטווח 14 יום', 'Williams %R', true],
  ['w_stage',   'מגמה שבועית', '', true],
  ['region',    'אזור', '', true],
  ['price',     'מחיר'],
];
/** Text columns start A to Z; numbers start with the highest. */
const ASCENDING_FIRST = ['ticker', 'region'];

/** Weekday labels, Sunday-first, Hebrew abbreviated */
const WEEKDAY_LABELS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];

/* ─── State ──────────────────────────────────────────────────────────────── */

/** @type {Array<object>} */
let allRows = [];
/** @type {Array<object>} */
let summaryDays = [];
/** @type {string|null} */
let selectedDate = null;
/** Counts day loads, so a late answer for a day no longer selected is dropped. */
let panelRequest = 0; // changes when the side panel closes or shows something else
let dayRequest = 0;
/** True from choosing a day until its rows arrive: the old day's rows are never shown under the new date. */
let dayLoading = false;
/** Message shown instead of the table while the selected day failed to load. */
let dayError = null;
// Default sort is RS, not Score. Over the 2-year study RS spans 67.9%→75.1%
// win and +8.3%→+17.9% median while Score is nearly flat (67.5%→70.9%), and
// the 2026-08-03 forward-return study found Score carries no information once
// RS is known (rho flips sign at random inside RS bands; RS still splits the
// populated Score bands by 14-24pp). Rows with no RS sort last — the
// comparator already pushes nulls to the bottom regardless of direction.
let sortKey = 'rs';
let sortDir = -1; // -1 = descending
/** Selected signal chip: '' for all, a SIGNAL_META key, or NEAR_FILTER. */
let signalFilter = '';
/** Whether the table also shows the columns marked "only with all columns". */
let allColumns = false;
/** Which tab is open. */
let activeTab = 'signals';
/** Every stored market day, oldest first, and whether loading them failed. */
let marketContextRows = [];
let marketFailed = false;
/** Calendar view state: which month/year the popover is currently showing */
let calViewYear  = 0;
let calViewMonth = 0; // 0-11
/** Whether to include near-* rows (silent watchlist). Off by default. */
let showNear = false;

/* ─── DOM helpers ─────────────────────────────────────────────────────────── */

/**
 * @param {string} sel
 * @returns {HTMLElement}
 */
const $ = (sel) => document.querySelector(sel);

/**
 * @param {string} sel
 * @returns {NodeList}
 */
const $$ = (sel) => document.querySelectorAll(sel);

function showState(msg) {
  const el = $('#state-msg');
  if (msg) {
    el.textContent = msg;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

/* ─── Signal names ────────────────────────────────────────────────────────── */

/** Every signal of a row, primary first, without repeats. */
function signalsOf(row) {
  const listed = String(row.signals || '').split(',').map((s) => s.trim());
  return [...new Set([(row.signal || '').trim(), ...listed])].filter(Boolean);
}

/** Human-readable name for a signal key. */
function readableSignal(name) {
  return SIGNAL_META[name]?.label || name;
}

/** One signal name with its quality dot. */
function badgeHTML(name) {
  const meta = SIGNAL_META[name];
  return `<span class="badge badge--${meta?.cls ?? 'low'}" title="${esc(meta?.code ?? name)}">${esc(readableSignal(name))}</span>`;
}

function signalBadgesHTML(row) {
  return `<span class="badges">${signalsOf(row).map(badgeHTML).join('')}</span>`;
}

/** The quiet line under the names: trend warning, day events, graduation, streak. */
function signalNotesHTML(r) {
  return [
    r.w_stage === 4 ? stageHTML(4) : '',
    ...tagList(r).map((t) => tagHTML(t, r)),
    r.graduated_from ? `<span class="is-strong">בסריקה הקודמת: ${esc(readableSignal(r.graduated_from))}</span>` : '',
    r.streak > 1 ? `<span>${Number(r.streak)} ימים ברצף</span>` : '',
  ].filter(Boolean).join(' · ');
}

/** Not in the previous scan, by either pipeline. A missing score_delta does not say that. */
const isNew = (r) => r.is_new === true;
const newTagHTML = (r) => (isNew(r) ? '<span class="new-tag">חדש</span>' : '');

/* ─── Score delta ─────────────────────────────────────────────────────────── */

/** Change from the previous scan, or nothing when it is new or unchanged. */
function scoreDeltaHTML(delta) {
  if (!delta) return '';
  const up = delta > 0;
  return ` <span class="delta ${up ? 'num-up' : 'num-down'}" title="שינוי מהסריקה הקודמת">${up ? '▲' : '▼'}${Math.abs(delta)}</span>`;
}

/* ─── Number formatting ───────────────────────────────────────────────────── */

/** @returns {string} */
function fmtPct(v) {
  if (v == null || v === '') return '—';
  const n = Number(v);
  if (Number.isNaN(n)) return '—';
  return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
}

/** @returns {string} */
function fmtPctClass(v) {
  if (v == null) return 'num-neu';
  const n = Number(v);
  if (n > 0)  return 'num-up';
  if (n < 0)  return 'num-down';
  return 'num-neu';
}

/** Isolated left to right, so the sign stays on the left of the number inside Hebrew text. */
function ltr(text, cls = '') {
  return `<bdi dir="ltr"${cls ? ` class="${cls}"` : ''}>${text}</bdi>`;
}

/** Percent coloured by direction. */
const pctHTML = (v) => ltr(fmtPct(v), fmtPctClass(v));

/** @returns {string} */
function fmtRvol(v) {
  if (v == null) return '—';
  return ltr('×' + Number(v).toFixed(1));
}

/** 2026-12-28 → 28.12.2026 */
function fmtDate(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('.') : iso || '—';
}
const dateHTML = (iso) => ltr(esc(fmtDate(iso)));

/** The rail spans the last 30% below the yearly high; the high is its far end. */
const RAIL_SPAN = 30;
function railHTML(ath) {
  if (ath == null) return '';
  const p = Math.min(100, Math.max(0, (-ath / RAIL_SPAN) * 100)).toFixed(1);
  return `<span class="rail" aria-hidden="true"><u style="width:${p}%"></u><i style="inset-inline-end:${p}%"></i></span>`;
}

/** @returns {string} */
function fmtPrice(v) {
  if (v == null) return '—';
  return ltr(Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }));
}

/* ─── Calendar popover ────────────────────────────────────────────────────── */

/**
 * Build a Set of dates that have data, and a Map of date → summary row.
 * Populated once summaryDays is loaded.
 * @type {Map<string, object>}
 */
let summaryByDate = new Map();

function buildSummaryIndex() {
  summaryByDate = new Map();
  for (const d of summaryDays) {
    summaryByDate.set(d.scan_date, d);
  }
}

/**
 * Render the calendar grid for calViewYear / calViewMonth.
 */
function renderCalendar() {
  const popover = $('#cal-popover');
  const grid    = $('#cal-grid');
  const label   = $('#cal-month-label');

  const monthNames = [
    'ינואר','פברואר','מרץ','אפריל','מאי','יוני',
    'יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר',
  ];
  label.textContent = `${monthNames[calViewMonth]} ${calViewYear}`;

  // Render weekday header if not yet done (idempotent)
  const wdRow = popover.querySelector('.cal-weekdays');
  if (wdRow && !wdRow.children.length) {
    wdRow.innerHTML = WEEKDAY_LABELS.map(
      (d) => `<span class="cal-wd">${d}</span>`
    ).join('');
  }

  // First day of month (0=Sun)
  const firstDow = new Date(calViewYear, calViewMonth, 1).getDay();
  // Total days in month
  const daysInMonth = new Date(calViewYear, calViewMonth + 1, 0).getDate();

  let html = '';

  // Leading empty cells
  for (let i = 0; i < firstDow; i++) {
    html += '<div class="cal-day cal-day--empty" aria-hidden="true"></div>';
  }

  // Day cells
  for (let d = 1; d <= daysInMonth; d++) {
    const mm   = String(calViewMonth + 1).padStart(2, '0');
    const dd   = String(d).padStart(2, '0');
    const iso  = `${calViewYear}-${mm}-${dd}`;
    const summ = summaryByDate.get(iso);
    const hasData  = !!summ;
    const selected = iso === selectedDate;

    if (hasData) {
      html += `
        <button
          type="button"
          class="cal-day"
          data-has-data="true"
          data-date="${iso}"
          data-selected="${selected}"
          tabindex="-1"
          aria-label="${fmtDate(iso)}, ${Number(summ.total)} שורות בסריקה"
          aria-pressed="${selected}"
        >
          <span>${d}</span>
          <span class="cal-day-count">${Number(summ.total)}</span>
        </button>`;
    } else {
      html += `<span class="cal-day" data-has-data="false" aria-hidden="true"><span>${d}</span></span>`;
    }
  }

  grid.innerHTML = html;
  const days = calDays();
  const first = days.find((c) => c.dataset.selected === 'true') || days[days.length - 1];
  if (first) first.tabIndex = 0;
}

const calDays = () => [...$$('#cal-grid .cal-day[data-has-data="true"]')];

function shiftCalMonth(by) {
  const d = new Date(calViewYear, calViewMonth + by, 1);
  calViewYear = d.getFullYear();
  calViewMonth = d.getMonth();
  renderCalendar();
}

/** Arrow keys walk the days that have a scan, across months. The page is right to left, so left is later. */
function onCalKey(e) {
  const cell = e.target.closest('.cal-day[data-date]');
  const by = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 7, ArrowUp: -7 }[e.key];
  if (!cell || !by) return;
  e.preventDefault();
  const dates = [...summaryByDate.keys()].sort();
  const t = Date.parse(cell.dataset.date) + by * 86400000;
  const target = new Date(t).toISOString().slice(0, 10);
  const next = by > 0 ? dates.find((d) => d >= target) : dates.findLast((d) => d <= target);
  if (!next) return;
  const [y, m] = next.split('-').map(Number);
  if (y !== calViewYear || m - 1 !== calViewMonth) {
    calViewYear = y;
    calViewMonth = m - 1;
    renderCalendar();
  }
  $(`#cal-grid [data-date="${next}"]`).focus();
}

function openCalPopover() {
  const popover = $('#cal-popover');
  const btn     = $('#btn-date-picker');
  popover.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  // Ensure we're viewing the month of the selected date
  if (selectedDate) {
    const parts = selectedDate.split('-');
    calViewYear  = parseInt(parts[0], 10);
    calViewMonth = parseInt(parts[1], 10) - 1;
  }
  renderCalendar();
  popover.querySelector('.cal-day[tabindex="0"]')?.focus();
}

function closeCalPopover() {
  const popover = $('#cal-popover');
  const btn     = $('#btn-date-picker');
  popover.hidden = true;
  btn.setAttribute('aria-expanded', 'false');
}

function toggleCalPopover() {
  const popover = $('#cal-popover');
  if (popover.hidden) {
    openCalPopover();
  } else {
    closeCalPopover();
  }
}

/**
 * Move to the adjacent data-day (offset = -1 for prev, +1 for next).
 * @param {number} offset
 */
function stepDay(offset) {
  if (!summaryDays.length) return;
  // summaryDays is newest-first per API contract
  const idx = summaryDays.findIndex((d) => d.scan_date === selectedDate);
  if (idx === -1) return;
  const next = idx - offset; // newest-first means subtract to go forward
  if (next < 0 || next >= summaryDays.length) return;
  closeCalPopover(); // it would keep showing the day we just left
  selectDay(summaryDays[next].scan_date);
}

function updateNavButtons() {
  const idx = summaryDays.findIndex((d) => d.scan_date === selectedDate);
  const btnPrev = $('#btn-prev-day');
  const btnNext = $('#btn-next-day');
  // prev = older day = higher index (newest-first array)
  const focused = document.activeElement;
  btnPrev.disabled = idx === -1 || idx >= summaryDays.length - 1;
  // next = newer day = lower index
  btnNext.disabled = idx <= 0;
  // Disabling the focused button would drop the focus to the page.
  if (focused === btnPrev || focused === btnNext) (focused.disabled ? $('#btn-date-picker') : focused).focus();
}

/* ─── Signal chips ────────────────────────────────────────────────────────── */

const matchesSignal = (r, key) => !key
  || (key === NEAR_FILTER ? isNearRow(r) : signalsOf(r).includes(key));

/** One chip per kind of signal found that day. A chosen chip stays, even at zero, so a filter is never hidden. */
function renderChips() {
  const kinds = [...Object.keys(SIGNAL_META).filter((k) => !k.startsWith('near')), NEAR_FILTER];
  const chips = kinds
    .map((key) => [key, key === NEAR_FILTER ? 'קרובות לאיתות' : readableSignal(key), allRows.filter((r) => matchesSignal(r, key)).length])
    .filter(([key, , n]) => n > 0 || key === signalFilter);
  $('#signal-chips').innerHTML = [['', 'הכול', null], ...chips].map(([key, label, n]) => `
    <button type="button" class="chip" data-signal="${key}" aria-pressed="${key === signalFilter}">${label}${n == null ? '' : `<b>${n}</b>`}</button>`).join('');
}

function setSignalFilter(key) {
  signalFilter = key;
  $$('#signal-chips .chip').forEach((c) => c.setAttribute('aria-pressed', c.dataset.signal === key));
  renderTable();
}

function clearFilters() {
  signalFilter = '';
  $('#search').value = '';
  $('#f-region').value = '';
  ['#f-stage2', '#f-hide4', '#f-grad'].forEach((id) => { $(id).checked = false; });
}

/** Filters behind the "more" button are counted on it, so none works unseen. */
function renderMoreCount() {
  const on = [$('#f-region').value, $('#f-hide4').checked, $('#f-grad').checked, showNear].filter(Boolean).length;
  $('#btn-more').textContent = on ? `עוד סינון (${on})` : 'עוד סינון';
  $('#btn-clear').hidden = !(signalFilter || $('#search').value || $('#f-region').value
    || ['#f-stage2', '#f-hide4', '#f-grad'].some((id) => $(id).checked));
}

/* ─── Dialog focus management ─────────────────────────────────────────────── */

/**
 * Elements that can hold focus inside a dialog. Deliberately excludes
 * `[tabindex="-1"]` — those are programmatic focus targets, not tab stops.
 */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Visible focusables inside `root`, in DOM order. */
function focusablesIn(root) {
  return [...root.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
    (el) => !el.hidden && el.offsetParent !== null
  );
}

/**
 * Make a dialog behave like one: move focus inside it and keep Tab within it.
 *
 * Both dialogs already declared `aria-modal="true"`, which tells assistive tech
 * the rest of the page is inert — but focus stayed on the trigger behind them
 * and Tab walked straight out into the page underneath. The claim and the
 * behaviour disagreed. `cal-popover` already did this correctly; this brings the
 * other two in line.
 *
 * Pass the element focus should return to on close (normally the trigger).
 */
function captureDialogFocus(dialog, returnTo) {
  dialog._returnFocusTo = returnTo instanceof HTMLElement ? returnTo : null;
  (focusablesIn(dialog)[0] ?? dialog).focus();

  // A panel re-opened in place (row → history) must not leave its old trap behind.
  if (dialog._trapHandler) document.removeEventListener('keydown', dialog._trapHandler, true);
  dialog._trapHandler = (e) => {
    if (e.key !== 'Tab') return;
    const items = focusablesIn(dialog);
    if (items.length === 0) { e.preventDefault(); dialog.focus(); return; }
    const first = items[0];
    const last  = items[items.length - 1];
    // Wrap at both ends, and pull focus back in if it escaped some other way.
    if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      e.preventDefault(); first.focus();
    }
  };
  document.addEventListener('keydown', dialog._trapHandler, true);
}

/** Undo captureDialogFocus and hand focus back to whatever opened the dialog. */
function releaseDialogFocus(dialog) {
  if (dialog._trapHandler) {
    document.removeEventListener('keydown', dialog._trapHandler, true);
    dialog._trapHandler = null;
  }
  const back = dialog._returnFocusTo;
  dialog._returnFocusTo = null;
  // isConnected: the table re-renders, so a row that opened the panel may be
  // gone by the time it closes. Focusing a detached node silently drops focus
  // to <body>, which strands a keyboard user at the top of the document.
  if (back && back.isConnected) back.focus();
}

/* ─── Chart modal (expanded view) ─────────────────────────────────────────── */

function closeChartModal() {
  const modal = $('#chart-modal');
  $('#chart-modal').hidden = true;
  $('#chart-modal-overlay').hidden = true;
  document.body.style.overflow = '';
  liveCharts['chart-modal-canvas']?.destroy();
  delete liveCharts['chart-modal-canvas'];
  if (modal._escHandler) { document.removeEventListener('keydown', modal._escHandler); modal._escHandler = null; }
  releaseDialogFocus(modal);
}

/* ─── Filtering / sorting ─────────────────────────────────────────────────── */

/**
 * Returns true if the row's primary signal is a "near" (silent watchlist) tier.
 * @param {object} r
 * @returns {boolean}
 */
function isNearRow(r) {
  return (r.signal || '').startsWith('near');
}

/**
 * RS at or above this keeps a near-tier row in the default view.
 *
 * The near tiers are collapsed because they are noisy — median 35 rows/day
 * against the 14 that show. But collapsing them by tier alone buried the best
 * name on the board: on 2026-08-14 CRDO sat at RS 97, second of 46, and went
 * on to +37% — while CLBT at RS 20 was displayed, because it happened to fire
 * a real tier. RS is the one ranking measured to carry information here (the
 * 2026-08-03 study; scoreRow does not), so it is what earns a row its place.
 *
 * 90 measured over the 55 scan days in D1: median +4 rows/day, worst day +13,
 * against a default view of 14. 85 would add 6/day, 95 only 2 and nothing at
 * all on 10 of 55 days.
 */
const NEAR_ALWAYS_SHOW_RS = 90;

/** A near-tier row strong enough to show without expanding the collapse. */
function isHighRsNearRow(r) {
  return isNearRow(r) && r.rs != null && r.rs >= NEAR_ALWAYS_SHOW_RS;
}

/** Count of rows hidden ONLY by the near-tier default filter (set by visibleRows). */
let hiddenNearCount = 0;
/** Count of near-tier rows currently visible (set by visibleRows) — drives the collapse label. */
let shownNearCount = 0;
/**
 * Index in the array visibleRows() returns where the promoted-near block
 * starts, or -1 when there is nothing to divide (no real rows shown, no
 * promoted near rows shown, or the user asked for near rows explicitly via
 * the near chip / search — in every one of those cases the list is
 * already one kind and a divider would separate nothing).
 */
let nearDividerIndex = -1;

function visibleRows() {
  const q    = ($('#search').value || '').trim().toUpperCase();
  const reg  = $('#f-region').value;
  const sig  = signalFilter;
  const s2   = $('#f-stage2').checked;
  const grad = $('#f-grad').checked;
  const hide4 = $('#f-hide4').checked;

  hiddenNearCount = 0;

  const filtered = allRows.filter((r) => {
    if (q    && !(r.ticker || '').toUpperCase().includes(q)) return false;
    if (reg  && r.region !== reg)   return false;
    // Matches the FULL signals list, not just the primary — merged rows
    // (e.g. "pullback,setupClose") must be findable by any of their signals.
    if (!matchesSignal(r, sig)) return false;
    if (s2   && r.stage2 !== 1)     return false;
    if (grad && !r.graduated_from)  return false;
    // Display filter only. A ticker search still finds the row, so it never comes back empty.
    // Rows with no stage (older days, setup-only) stay visible.
    if (hide4 && !q && r.w_stage === 4) return false;

    // Near-tier filter: hide near-* rows unless showNear is on, the user
    // chose the near chip, they searched for a
    // ticker, or the row's RS clears NEAR_ALWAYS_SHOW_RS. Counted after the
    // other filters so the "show more" button reports how many rows it reveals.
    //
    // `|| !!q` — a ticker search must never come back empty because the name
    // happens to be a near row. Searching CRDO on 2026-08-14 returned a blank
    // table and a generic "load 1 more" button, even though the row was right
    // there, RS 97, #2 of 46 by the dashboard's own default sort. jumpToDay
    // already forces showNear for exactly this reason ("it would otherwise
    // land on an empty table"); typing in the search box deserves the same.
    const nearExplicit = sig === NEAR_FILTER || !!q;
    if (!showNear && !nearExplicit && isNearRow(r) && !isHighRsNearRow(r)) {
      hiddenNearCount++;
      return false;
    }
    return true;
  });

  shownNearCount = filtered.filter(isNearRow).length;

  // Real signals stay their own block above promoted near rows, each block
  // sorted independently by the chosen column. Rationale (Kobi, 2026-08-18):
  // a near-miss outranking a real signal by raw RS — TEAM at RS 99 above
  // CRDO's real signal at 98 — read as clutter, not confidence. This keeps
  // RS (or whatever column is sorted) meaningful WITHIN each group instead of
  // letting a promoted row's RS put it ahead of every real signal on the
  // board. Trade-off, stated once rather than re-discovered: clicking a
  // column header re-sorts inside each block, not across the whole table —
  // a promoted near row can never climb above a real one, by design.
  const real = filtered.filter((r) => !isNearRow(r)).sort(compareRows);
  const near = filtered.filter((r) => isNearRow(r)).sort(compareRows);
  nearDividerIndex = (real.length > 0 && near.length > 0) ? real.length : -1;
  return [...real, ...near];
}

/** The sort comparator visibleRows() applies within each block. */
function compareRows(a, b) {
  let x = a[sortKey], y = b[sortKey];
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  if (typeof x === 'string') x = x.toLowerCase();
  if (typeof y === 'string') y = y.toLowerCase();
  return (x > y ? 1 : x < y ? -1 : 0) * sortDir;
}

/* ─── Sorting ─────────────────────────────────────────────────────────────── */

const shownCols = () => COLS.filter(([, , , extra]) => allColumns || !extra);

function setSort(key) {
  if (sortKey === key) sortDir *= -1;
  else { sortKey = key; sortDir = ASCENDING_FIRST.includes(key) ? 1 : -1; }
  renderTable();
}

/** Column headers are real buttons: keyboard and screen reader sort exactly like the mouse. */
function renderHead() {
  const cells = shownCols().map(([k, label, code]) => {
    const sub = code ? `<small>${code}</small>` : '';
    const scale = k === 'ath_pct' ? `<span class="rail-scale" aria-hidden="true">${ltr(`-${RAIL_SPAN}%`)}<span>השיא</span></span>` : '';
    if (k === 'signals') return `<th scope="col">${label}</th>`;
    const on = sortKey === k;
    const arrow = on ? (sortDir < 0 ? ' ↓' : ' ↑') : '';
    return `<th scope="col" aria-sort="${on ? (sortDir < 0 ? 'descending' : 'ascending') : 'none'}">`
      + `<button type="button" data-k="${k}">${label}${arrow}${sub}</button>${scale}</th>`;
  });
  $('#grid-head').innerHTML = `<tr>${cells.join('')}</tr>`;
  $('#sort').value = sortKey;
  $('#btn-sort-dir').textContent = sortDir < 0 ? '↓' : '↑';
  $('#btn-sort-dir').setAttribute('aria-label', sortDir < 0 ? 'מהגבוה לנמוך. לחיצה הופכת' : 'מהנמוך לגבוה. לחיצה הופכת');
}

const countOf = (n) => (n === 1 ? 'מניה אחת' : `${n} מניות`);

/* ─── Table and cards ─────────────────────────────────────────────────────── */

const CELLS = {
  // Sector and sub-sector come from the sheet, which has no validation: always escaped.
  ticker: (r) => `<b class="tk" dir="ltr">${esc(r.ticker)}</b>${newTagHTML(r)}<small>${sectorHTML(r)}</small>`,
  signals: (r) => `${signalBadgesHTML(r)}<small>${signalNotesHTML(r)}</small>`,
  rs: (r) => (r.rs == null ? '—' : `<b>${Number(r.rs)}</b>${rsFlameHTML(r.rs)}`),
  rvol: (r) => fmtRvol(r.rvol),
  ath_pct: (r) => (r.ath_pct == null ? '—' : `<span class="rail-cell">${ltr(fmtPct(r.ath_pct))}${railHTML(r.ath_pct)}</span>`),
  day_pct: (r) => pctHTML(r.day_pct),
  score: (r) => `${r.score ?? '—'}${scoreDeltaHTML(r.score_delta)}`,
  // Price vs the average cost of everyone who bought since the 52-week high. A level to look at;
  // nothing scores or ranks on it (2026-10-06 study: no edge).
  avwap_ath_pct: (r) => pctHTML(r.avwap_ath_pct),
  wr14: (r) => (r.wr14 == null ? '—' : ltr(Number(r.wr14).toFixed(0))),
  w_stage: (r) => stageHTML(r.w_stage),
  region: (r) => esc(regionLabel(r.region)),
  price: (r) => fmtPrice(r.price),
};

function sectorHTML(r) {
  return [r.sector, window.subSectorOf(r.ticker)].filter(Boolean).map(esc).join(' · ');
}

function cardHTML(r, i) {
  const notes = signalNotesHTML(r);
  return `
    <button type="button" class="signal-card" data-i="${i}">
      <span class="sc-line"><span><b class="tk" dir="ltr">${esc(r.ticker)}</b>${newTagHTML(r)}</span>
        <span>${fmtPrice(r.price)} ${pctHTML(r.day_pct)}</span></span>
      <span class="sc-line">${signalBadgesHTML(r)}<small>${sectorHTML(r)}</small></span>
      ${notes ? `<small>${notes}</small>` : ''}
      ${r.ath_pct == null ? '' : `<span class="sc-rail">${railHTML(r.ath_pct)}<small>${ltr(fmtPct(r.ath_pct))} מהשיא</small></span>`}
      <small>חוזק ${r.rs ?? '—'}${rsFlameHTML(r.rs)} · נפח ${fmtRvol(r.rvol)} · ציון ${r.score ?? '—'}${scoreDeltaHTML(r.score_delta)}</small>
    </button>`;
}

function renderTable() {
  renderHead();
  renderMoreCount();

  const vr = visibleRows();
  const total = allRows.length;
  $('#row-count').textContent = vr.length === total
    ? countOf(vr.length)
    : `${vr.length} מוצגות מתוך ${total}`;
  // A ticker search with no rows on this day is the exact case the old search
  // dead-ended on. Offer the cross-day lookup instead of "אין תוצאות".
  const q = ($('#search').value || '').trim().toUpperCase();
  const filteredOut = q && allRows.some((r) => (r.ticker || '').toUpperCase().includes(q));
  if (dayLoading) {
    $('#row-count').textContent = '';
    hideTickerMiss();
    showState('טוען…');
  } else if (dayError) {
    $('#row-count').textContent = '';
    hideTickerMiss();
    showState(dayError);
  } else if (vr.length === 0 && !hiddenNearCount && filteredOut) {
    hideTickerMiss();
    showState(`יש התאמה ל-${q} בסריקה של ${fmtDate(selectedDate)}, אבל סינון פעיל מסתיר אותה`);
  } else if (vr.length === 0 && !hiddenNearCount && q) {
    showState(null);
    showTickerMiss(q);
  } else {
    hideTickerMiss();
    showState(vr.length === 0 && !hiddenNearCount ? 'אין תוצאות לסינון הנוכחי' : null);
  }
  renderShowMore();

  const cols = shownCols();
  $('#grid-body').innerHTML = vr.map((r, i) => (i === nearDividerIndex ? nearDividerRowHTML(cols.length) : '')
    + `<tr data-i="${i}" tabindex="0">${cols.map(([k]) => `<td class="col-${k}">${CELLS[k](r)}</td>`).join('')}</tr>`).join('');
  $('#card-list').innerHTML = vr.map((r, i) => (i === nearDividerIndex ? nearDividerCardHTML() : '') + cardHTML(r, i)).join('');

  $$('#grid-body tr[data-i]').forEach((tr) => {
    const open = () => openDeepDive(vr[Number(tr.dataset.i)], tr);
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
  $$('#card-list .signal-card').forEach((card) => {
    card.addEventListener('click', () => openDeepDive(vr[Number(card.dataset.i)], card));
  });
}

/**
 * Divider between the real-signal block and the promoted near rows below it
 * (RS >= NEAR_ALWAYS_SHOW_RS). Carries no data-i, so it is never clickable.
 */
const NEAR_DIVIDER = `קרובות לאיתות, עם חוזק ${NEAR_ALWAYS_SHOW_RS} ומעלה. עדיין לא איתות מלא`;
const nearDividerRowHTML = (span) => `<tr class="near-divider"><td colspan="${span}">${NEAR_DIVIDER}</td></tr>`;
const nearDividerCardHTML = () => `<p class="near-divider">${NEAR_DIVIDER}</p>`;

/* ─── Show-more (near tier) ───────────────────────────────────────────────── */

/**
 * Render the near-tier toggle button under the table. While near rows are
 * hidden it offers to load them; once loaded it flips to a collapse action
 * (kept in sync with the #f-near checkbox). Hidden when the near chip is
 * selected (nothing to toggle) or no near rows
 * exist for the current filters.
 */
function renderShowMore() {
  const wrap = $('#show-more-wrap');
  const btn  = $('#btn-show-more');
  if (!wrap || !btn) return;

  if (signalFilter === NEAR_FILTER) {
    wrap.hidden = true;
  } else if (hiddenNearCount > 0) {
    btn.textContent = hiddenNearCount === 1 ? 'הצג עוד מניה אחת שקרובה לאיתות' : `הצג עוד ${hiddenNearCount} מניות שקרובות לאיתות`;
    wrap.hidden = false;
  } else if (showNear && shownNearCount > 0) {
    btn.textContent = 'הסתר את המניות שרק קרובות לאיתות';
    wrap.hidden = false;
  } else {
    wrap.hidden = true;
  }
}

/* ─── Deep-dive panel ─────────────────────────────────────────────────────── */

/** BASE points per signal kind — client-side mirror of dashboardRows.scoreRow
 *  (lean kinds) and the setup-backfill scoring (setup kinds). */
const SCORE_BASE = {
  pullback: 50, creep: 42, nearPullback: 38, highVolume: 30,
  nearHighVol: 18, breakout: 12, nearBreakout: 8,
  setupFull: 60, setupRecovery: 55, setupClose: 40,
};

/**
 * Itemized score breakdown for the deep-dive. Mirrors the server formulas;
 * any drift (regime bonus, historic formula versions) lands in a residual
 * line so the items always sum to the actual score.
 * @returns {Array<[string, number]>}
 */
function scoreBreakdown(r) {
  const sigs = (r.signals || r.signal || '').split(',').map((s) => s.trim()).filter(Boolean);
  const isSetupOnly = sigs.length > 0 && sigs.every((s) => s.startsWith('setup'));
  const items = [];
  const rvolTerm = Math.min(r.rvol || 0, 6) * 5;

  if (r.setup_score != null) {
    // Both engines hit and the setup score was higher (see mergeSetup.ts).
    items.push(['ציון המנוע השני (הגבוה מהשניים)', r.setup_score]);
    items.push(['שני המנועים יחד', 12]);
  } else if (isSetupOnly) {
    // Setup-backfill rows: BASE + min(RVOL,6)*5 + Stage2 + RS>=90 bonus.
    const base = Math.max(...sigs.map((s) => SCORE_BASE[s] ?? 0));
    items.push([readableSignal(sigs[0]), base]);
    items.push(['נפח מול הרגיל', Math.round(rvolTerm)]);
    if (r.stage2) items.push(['מגמת עלייה', 20]);
    if ((r.rs ?? 0) >= 90) items.push(['חוזק 90 ומעלה', 10]);
  } else {
    const leanSigs = sigs.filter((s) => !s.startsWith('setup'));
    const base = Math.max(...leanSigs.map((s) => SCORE_BASE[s] ?? 0), 0);
    const strongest = leanSigs.find((s) => (SCORE_BASE[s] ?? 0) === base) || leanSigs[0] || '';
    items.push([readableSignal(strongest), base]);
    items.push(['נפח מול הרגיל', Math.round(rvolTerm)]);
    if (r.stage2) items.push(['מגמת עלייה', 20]);
    if (r.dist_pivot != null) {
      const piv = Math.max(0, 10 - r.dist_pivot * 4);
      if (piv > 0) items.push(['קרבה לרמת הפריצה', Math.round(piv)]);
    }
    if (sigs.length > 1) items.push([`${sigs.length} איתותים יחד`, (sigs.length - 1) * 12]);
    if (leanSigs.includes('highVolume') && (r.day_pct || 0) < 0) items.push(['נפח חריג ביום ירידה', -25]);
    if ((r.rvol || 0) >= 8) items.push(['נפח קיצוני, פי 8 ומעלה', -15]);
    if (r.ath_pct != null && r.ath_pct < -30) items.push(['יותר מ-30% מתחת לשיא', -20]);
    if (/ETF/i.test(r.sector || '')) items.push(['קרן סל', -12]);
  }

  const sum = items.reduce((a, [, v]) => a + v, 0);
  const resid = Math.round((r.score ?? sum) - sum);
  if (resid !== 0) items.push(['מצב השוק ועיגול', resid]);
  return items;
}

function scoreBreakdownHTML(r) {
  if (r.score == null) return '';
  const items = scoreBreakdown(r);
  const top = Math.max(...items.map(([, pts]) => Math.abs(pts)), 1);
  return `
    <h3>ממה מורכב הציון ${r.score}</h3>
    <ul class="dd-parts">${items.map(([label, pts]) => `
      <li><span>${esc(label)}</span><i class="${pts < 0 ? 'is-minus' : ''}" style="width:${(Math.abs(pts) / top) * 100}%"></i>${ltr((pts > 0 ? '+' : '') + pts)}</li>`).join('')}
    </ul>`;
}

/**
 * Open the side panel with arbitrary content. Shared by the row deep-dive and
 * the ticker-history view so both get the same close button, overlay, Escape
 * handling and focus behaviour.
 * @param {string} html - must contain a #btn-close-dd button
 * @param {HTMLElement|null} [opener] - element focus returns to on close;
 *   defaults to whatever had focus. Ignored on a re-open, so a row → history
 *   hop still returns to the row.
 */
function openPanel(html, opener = null) {
  const panel   = $('#deepdive');
  const overlay = $('#deepdive-overlay');

  // Re-opening without closing (row → history) would otherwise stack handlers.
  if (panel._escHandler) {
    document.removeEventListener('keydown', panel._escHandler);
    panel._escHandler = null;
  }

  panelRequest += 1;
  $('#deepdive-inner').innerHTML = html;
  panel.hidden   = false;
  overlay.hidden = false;
  overlay.removeAttribute('aria-hidden');
  panel.scrollTop = 0;

  panel.querySelector('#btn-close-dd').addEventListener('click', closeDeepDive);
  overlay.addEventListener('click', closeDeepDive, { once: true });

  panel._escHandler = (e) => { if (e.key === 'Escape') closeDeepDive(); };
  document.addEventListener('keydown', panel._escHandler);

  // The panel declares aria-modal="true", so the page behind it must actually
  // be inert: lock body scroll and keep focus inside. Re-opening in place
  // (row → history) keeps the ORIGINAL opener, so closing the history view
  // still hands focus back to the row that started the journey.
  document.body.style.overflow = 'hidden';
  captureDialogFocus(panel, panel._returnFocusTo ?? opener ?? document.activeElement);
}

const tvUrl = (ticker) => `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(String(ticker || '').replace(/\./g, '-'))}`;
const tvLinkHTML = (ticker) => `<a class="dd-tv-link" href="${tvUrl(ticker)}" target="_blank" rel="noopener noreferrer">פתח בטריידינג-וויו</a>`;
const panelHeadHTML = (ticker, sub = '') => `
  <header class="dd-head">
    <div><h2 class="dd-ticker"><bdi dir="ltr">${esc(ticker)}</bdi></h2><p class="dd-sub">${sub}</p></div>
    <button type="button" class="btn-close" id="btn-close-dd" aria-label="סגירה">${iconHTML('close')}</button>
  </header>`;
const factHTML = (label, value, note = '') => `
  <div class="dd-kv"><dt class="dd-k">${label}</dt><dd class="dd-v">${value}</dd>${note ? `<dd class="dd-note">${note}</dd>` : ''}</div>`;

/** One sentence: why the stock is on the list, and what speaks against it. */
function whyHTML(r) {
  const rvol = r.rvol == null ? '' : `הנפח היום פי ${ltr(Number(r.rvol).toFixed(1))} מהרגיל. `;
  const near = r.dist_pivot > 0 ? `המחיר ${ltr(Number(r.dist_pivot).toFixed(1) + '%')} מתחת לרמת הפריצה. ` : '';
  const down = r.w_stage === 4 ? '<b class="num-down">המניה במגמת ירידה, לכן זה לא איתות קנייה.</b> ' : '';
  const notes = [
    ...tagList(r).map((t) => TAG_LABELS[t][0]),
    r.graduated_from ? `בסריקה הקודמת האיתות היה ${esc(readableSignal(r.graduated_from))}` : '',
    r.streak > 1 ? `${Number(r.streak)} ימים ברצף ברשימה` : isNew(r) ? 'לא הייתה בסריקה הקודמת' : '',
  ].filter(Boolean).join('. ');
  return `${signalBadgesHTML(r)}<p>${down}${near}${rvol}${notes ? `${notes}.` : ''}</p>`;
}

function factsHTML(r) {
  const rsNote = r.rs == null ? ''
    : `חזקה מ-${ltr(`${Number(r.rs)}%`)} מהמניות שבסריקה, לפי 3 חודשים${r.rs >= RS_TOP_MIN ? '. קצה עליון, ועדיין לא איתות כניסה בפני עצמו' : ''}`;
  const wrNote = r.wr14 == null ? '' : r.wr14 >= -20 ? 'קרוב לגבוה של התקופה' : r.wr14 <= -80 ? 'קרוב לנמוך של התקופה' : 'בין הקצוות';
  const avwapNote = r.avwap_ath_pct == null ? '' : `מי שקנה מאז השיא ${r.avwap_ath_pct >= 0 ? 'ברווח' : 'בהפסד'} בממוצע`;
  // dist_pivot is stored as "% still below the level" (0 once broken out); shown with the bases tab's sign.
  const pivot = r.dist_pivot == null ? '—' : r.dist_pivot > 0 ? ltr(fmtPct(-r.dist_pivot)) : 'מעל הרמה';
  return `<dl class="dd-grid">${[
    factHTML('חוזק מול השוק', r.rs == null ? '—' : `${Number(r.rs)}${rsFlameHTML(r.rs)}`, rsNote),
    factHTML('נפח מול הרגיל', fmtRvol(r.rvol), 'מול הממוצע של המניה עצמה'),
    factHTML('מרחק מהשיא השנתי', ltr(fmtPct(r.ath_pct)), 'השיא של 52 השבועות האחרונים'),
    factHTML('מרחק מרמת הפריצה', pivot, 'התקרה של טווח המסחר האחרון'),
    factHTML('מגמה שבועית', stageHTML(r.w_stage), r.w_stage == null ? '' : `שלב ${Number(r.w_stage)} מתוך 4`),
    factHTML('מגמת עלייה לפי ממוצעים', r.stage2 ? 'כן' : 'לא', 'מחיר מעל ממוצע 50, והוא מעל ממוצע 200'),
    factHTML('מול מחיר קנייה ממוצע', pctHTML(r.avwap_ath_pct), avwapNote),
    factHTML('מיקום בטווח 14 יום', r.wr14 == null ? '—' : ltr(Number(r.wr14).toFixed(0)), wrNote),
  ].join('')}</dl>`;
}

function openDeepDive(r, opener = null) {
  openPanel(`
    ${panelHeadHTML(r.ticker, [sectorHTML(r), esc(regionLabel(r.region))].filter(Boolean).join(' · '))}
    <p class="dd-price">${fmtPrice(r.price)} <span>${pctHTML(r.day_pct)} היום</span></p>
    <div class="dd-why">${whyHTML(r)}</div>
    <div class="dd-chart" id="dd-chart"></div>
    ${factsHTML(r)}
    ${scoreBreakdownHTML(r)}
    <div class="dd-actions">
      <button type="button" class="dd-history-btn" data-ticker="${esc(r.ticker || '')}">כל ההופעות בהיסטוריה</button>
      ${tvLinkHTML(r.ticker)}
    </div>`, opener);

  window.mountSignalChart?.($('#dd-chart'), r.ticker, r.scan_date || selectedDate, r.dist_pivot);

  const histBtn = $('#deepdive').querySelector('.dd-history-btn');
  if (histBtn) histBtn.addEventListener('click', () => openTickerHistory(histBtn.dataset.ticker));
}

function closeDeepDive() {
  const panel   = $('#deepdive');
  const overlay = $('#deepdive-overlay');
  panelRequest += 1;
  panel.hidden   = true;
  overlay.hidden = true;
  overlay.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  if (panel._escHandler) {
    document.removeEventListener('keydown', panel._escHandler);
    panel._escHandler = null;
  }
  releaseDialogFocus(panel);
}

/* ─── Ticker history (cross-day search) ───────────────────────────────────── */

/**
 * Every ticker ever scanned: [{ticker, appearances, last_seen}]. Loaded once,
 * feeds the search box's <datalist> so names that are NOT in today's scan can
 * still be typed and looked up.
 * @type {Array<object>}
 */
let tickerIndex = [];

/** Escape a value for interpolation into HTML. Ticker text is user-typed. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

async function loadTickerIndex() {
  try {
    const resp = await fetch('/api/tickers');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    tickerIndex = await resp.json();
  } catch {
    tickerIndex = []; // autocomplete is a convenience — search still works without it
    return;
  }
  $('#ticker-list').innerHTML = tickerIndex
    .map((t) => `<option value="${esc(t.ticker)}">${esc(t.last_seen)} · ${t.appearances} הופעות</option>`)
    .join('');
}

/**
 * Inline prompt shown when a ticker search matches nothing on the selected day.
 * The last-seen date comes from the already-loaded index, so the answer to
 * "when did it last fire?" appears without a round trip.
 * @param {string} q - the uppercased search query
 */
function showTickerMiss(q) {
  const el = $('#ticker-miss');
  const exact = tickerIndex.find((t) => t.ticker === q);
  const prefix = exact ? [] : tickerIndex.filter((t) => t.ticker.startsWith(q)).slice(0, 6);

  if (exact) {
    el.innerHTML = `
      ${iconHTML('history')}
      <span><strong>${esc(q)}</strong> לא בסריקה של ${dateHTML(selectedDate)},
      והופיעה לאחרונה ב-<strong>${dateHTML(exact.last_seen)}</strong> (${exact.appearances} הופעות)</span>
      <button type="button" class="btn-miss" data-ticker="${esc(q)}">${iconHTML('open_in_new')}פתח היסטוריה</button>`;
  } else if (prefix.length) {
    el.innerHTML = `
      ${iconHTML('search')}
      <span>אין <strong>${esc(q)}</strong> בסריקה של ${dateHTML(selectedDate)}. אולי:</span>
      ${prefix.map((t) => `<button type="button" class="btn-miss" data-ticker="${esc(t.ticker)}">${esc(t.ticker)}<span class="btn-miss-meta">${dateHTML(t.last_seen)}</span></button>`).join('')}`;
  } else {
    el.innerHTML = `
      ${iconHTML('search_off')}
      <span><strong>${esc(q)}</strong> לא הופיעה באף סריקה.</span>
      <button type="button" class="btn-miss" data-ticker="${esc(q)}">${iconHTML('open_in_new')}בדוק בהיסטוריה</button>`;
  }

  el.hidden = false;
  el.querySelectorAll('.btn-miss').forEach((b) =>
    b.addEventListener('click', () => openTickerHistory(b.dataset.ticker))
  );
}

function hideTickerMiss() {
  const el = $('#ticker-miss');
  el.hidden = true;
  el.innerHTML = '';
}

/** "לפני 4 ימי סריקה" / "בסריקה האחרונה" */
function sinceLabel(n) {
  if (n == null) return '';
  if (n === 0) return 'בסריקה האחרונה';
  if (n === 1) return 'לפני יום סריקה אחד';
  return `לפני ${n} ימי סריקה`;
}

/** One highlighted appearance ("the day it jumped"), or '' if there is none. */
function peakCardHTML(label, icon, row, valueHTML) {
  if (!row) return '';
  return `
    <button type="button" class="th-peak" data-date="${esc(row.scan_date)}">
      <span class="th-peak-label">${iconHTML(icon)}${label}</span>
      <span class="th-peak-value">${valueHTML}</span>
      <span class="th-peak-date">${dateHTML(row.scan_date)}</span>
    </button>`;
}

function tickerHistoryHTML(h) {
  const latest = h.appearances[0];
  const head = panelHeadHTML(h.ticker, latest
    ? [latest.sector, window.subSectorOf(h.ticker), regionLabel(latest.region)].filter(Boolean).map(esc).join(' · ') : '');

  // Never scanned into a signal — say exactly that, and over what window, so
  // it does not read as "this stock never moved". The radar only records days
  // a name cleared the filter.
  if (h.total === 0) {
    const sugg = (h.suggestions || []).length
      ? `<div class="th-sub">אולי התכוונת:</div>
         <div class="th-suggest">${h.suggestions.map((s) => `
           <button type="button" class="th-sugg-btn" data-ticker="${esc(s.ticker)}">
             ${esc(s.ticker)}<span class="th-sugg-meta">${dateHTML(s.last_seen)}</span>
           </button>`).join('')}</div>`
      : '';
    return `${head}
      <div class="th-empty">
        ${iconHTML('search_off')}
        <p><strong>${esc(h.ticker)}</strong> לא הופיעה באף סריקה.</p>
        <p class="th-note">
          ההיסטוריה מכסה ${h.scanned_days} ימי סריקה, מ-${dateHTML(h.history_from)} עד ${dateHTML(h.history_to)}.
          נרשמים רק ימים שבהם המניה עברה את הסינון, אז היעדר שורה לא אומר שהיא לא זזה.
        </p>
      </div>
      ${sugg}`;
  }

  const kv = [
    ['סה"כ הופעות', h.total],
    ['הופעה ראשונה', dateHTML(h.first_seen)],
    ['רצף הכי ארוך', `${h.longest_streak} ימים`],
    ['רצף אחרון', `${h.latest_streak} ימים`],
  ].map(([k, v]) => factHTML(k, v)).join('');

  const signalChips = Object.entries(h.by_signal)
    .sort((a, b) => b[1] - a[1])
    .map(([sig, n]) => `<span class="th-chip">${badgeHTML(sig)}<span class="th-chip-n">×${n}</span></span>`)
    .join('');

  const peaks = [
    peakCardHTML('שיא הנפח', 'bolt', h.peak_rvol, fmtRvol(h.peak_rvol && h.peak_rvol.rvol)),
    peakCardHTML('היום הכי חזק', 'trending_up', h.peak_day,
      pctHTML(h.peak_day && h.peak_day.day_pct)),
    peakCardHTML('שיא הציון', 'star', h.peak_score, String((h.peak_score && h.peak_score.score) ?? '—')),
  ].join('');

  const rows = h.appearances.map((r) => `
    <tr class="th-row" data-pick="${esc(r.scan_date)}" tabindex="0"
        title="הצג כמה עשתה מאז ההופעה הזאת">
      <td class="th-date">
        <span>${dateHTML(r.scan_date)}</span>
        <button type="button" class="th-jump" data-date="${esc(r.scan_date)}"
                aria-label="מעבר ליום ${fmtDate(r.scan_date)}"
                title="מעבר ליום הזה">${iconHTML('open_in_new')}</button>
      </td>
      <td class="th-badges">${signalBadgesHTML(r)}</td>
      <td>${fmtRvol(r.rvol)}</td>
      <td>${pctHTML(r.day_pct)}</td>
      <td>${r.rs != null ? r.rs : '—'}</td>
      <td>${r.score ?? '—'}</td>
    </tr>`).join('');

  return `${head}
    <div class="th-headline">
      <div class="th-headline-label">${iconHTML('event_available')}הופיעה לאחרונה</div>
      <div class="th-headline-date">${dateHTML(h.last_seen)}</div>
      <div class="th-headline-since">${sinceLabel(h.scan_days_since)}</div>
      <div class="th-headline-badges">${signalBadgesHTML(latest)}</div>
    </div>

    <dl class="dd-grid">${kv}</dl>
    ${peaks ? `<h3>שיאים</h3><div class="th-peaks">${peaks}</div>` : ''}
    ${signalChips ? `<h3>סוגי איתות</h3><div class="th-chips">${signalChips}</div>` : ''}

    <h3>כל ההופעות (${h.total})</h3>
    <p class="th-note">לחיצה על שורה מראה כמה המניה עשתה מאז. ${iconHTML('open_in_new')} עובר לאותו יום.</p>
    <div class="th-since" id="th-since" hidden></div>
    <div class="th-table-wrap">
      <table class="th-table">
        <thead><tr><th>תאריך</th><th>איתות</th><th>נפח</th><th>באותו יום</th><th>חוזק</th><th>ציון</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="th-note">
      מוצגים רק ימים שבהם המניה עברה את הסינון, מתוך ${h.scanned_days} ימי סריקה,
      מ-${dateHTML(h.history_from)} עד ${dateHTML(h.history_to)}.
    </p>
    ${tvLinkHTML(h.ticker)}`;
}

/** A price ratio this large between two dates may be a split rather than a move. */
const SPLIT_RATIO = 1.8;

/**
 * "What has it done since the signal I picked."
 *
 * Pure so it can be tested without a DOM: returns a state plus the numbers,
 * and the renderer decides how to phrase it. Stored prices are raw, so a split
 * (or a unit change) between the two dates distorts their ratio. The candle
 * series is adjusted: it supplies the signal-day price, and today's price too
 * when it reaches that date. Where the two sides cannot be matched, a jump
 * beyond SPLIT_RATIO is flagged, and a fall of that size shows no percent.
 *
 * @param {{scan_date: string, price: ?number}} pick - the chosen appearance
 * @param {?number} latestPrice
 * @param {?string} latestDate
 * @param {?{d: string[], c: number[]}} [series] - daily closes of the ticker
 */
function buildSinceSignal(pick, latestPrice, latestDate, series) {
  if (!pick || pick.price == null) return { state: 'no-then' };
  // rs_daily.price only started filling 2026-08-17; before that there is
  // genuinely no "today" to compare against, and saying so beats a 0%.
  if (latestPrice == null || !latestDate) return { state: 'no-now', then: pick.price };
  if (!(pick.price > 0)) return { state: 'no-then' };

  const closeOn = (date) => {
    const i = series?.d?.indexOf(date) ?? -1;
    return i >= 0 && series.c[i] > 0 ? series.c[i] : null;
  };
  const adjusted = closeOn(pick.scan_date);
  const then = adjusted ?? pick.price;
  let now = latestPrice;
  let split = false;
  let fell = false;
  if (adjusted != null && series.d[series.d.length - 1] === latestDate && closeOn(latestDate) != null) {
    now = closeOn(latestDate);
  } else {
    const ratio = latestPrice / ((adjusted != null && series.c[series.c.length - 1]) || pick.price);
    fell = ratio < 1 / SPLIT_RATIO;
    split = fell || ratio > SPLIT_RATIO;
  }
  return {
    state: 'ok',
    then,
    now,
    pct: fell ? null : (now / then - 1) * 100,
    split,
    days: daysBetween(pick.scan_date, latestDate),
    from: pick.scan_date,
    to: latestDate,
  };
}

/** Render the comparison into #th-since. */
function renderSinceSignal(pick, latestPrice, latestDate, series) {
  const el = $('#th-since');
  if (!el) return;
  const r = buildSinceSignal(pick, latestPrice, latestDate, series);

  if (r.state === 'no-then') {
    el.className = 'th-since is-empty';
    el.innerHTML = `${iconHTML('help')}אין מחיר שמור להופעה הזאת`;
  } else if (r.state === 'no-now') {
    el.className = 'th-since is-empty';
    el.innerHTML = `${iconHTML('help')}אין מחיר עדכני למניה הזאת — `
      + `מחיר יומי נשמר רק מ-17.08.2026 ואילך`;
  } else {
    el.className = r.pct == null ? 'th-since' : `th-since is-${r.pct >= 0 ? 'up' : 'down'}`;
    el.innerHTML = `
      <div class="th-since-head">${iconHTML('straighten')}מאז ההופעה ב-${dateHTML(r.from)}</div>
      <div class="th-since-grid">
        <div><span class="th-since-k">מחיר אז</span><span class="th-since-v">${fmtPrice(r.then)}</span></div>
        <div><span class="th-since-k">מחיר ב-${dateHTML(r.to)}</span><span class="th-since-v">${fmtPrice(r.now)}</span></div>
        <div><span class="th-since-k">שינוי</span><span class="th-since-v th-since-pct">${ltr(fmtPct(r.pct))}</span></div>
        <div><span class="th-since-k">ימים</span><span class="th-since-v">${r.days ?? '—'}</span></div>
      </div>
      ${r.split ? `<p class="th-since-split">${iconHTML('warning')}ייתכן פיצול, בדוק בגרף</p>` : ''}`;
  }
  el.hidden = false;
}

/**
 * Look a ticker up across EVERY scan day and show it in the side panel.
 * @param {string} raw - user-typed or clicked ticker
 */
async function openTickerHistory(raw) {
  const ticker = (raw || '').trim().toUpperCase();
  if (!ticker) return;

  openPanel(`
    ${panelHeadHTML(ticker)}
    <div class="th-loading">${iconHTML('hourglass_empty')}טוען היסטוריה…</div>`);
  const request = panelRequest;

  let h;
  try {
    const resp = await fetch(`/api/ticker?t=${encodeURIComponent(ticker)}`);
    // 400 = the API rejected the string as a ticker; say that rather than
    // reporting a transport error the user cannot act on.
    if (resp.status === 400) throw new Error(`"${ticker}" לא נראה כמו סימבול של מניה`);
    if (!resp.ok) throw new Error(`שגיאה בטעינת ההיסטוריה: HTTP ${resp.status}`);
    h = await resp.json();
  } catch (err) {
    if (request !== panelRequest) return;
    openPanel(`
      ${panelHeadHTML(ticker)}
      <div class="th-empty">${iconHTML('error')}<p>${esc(err.message || 'שגיאה בטעינת ההיסטוריה')}</p></div>`);
    return;
  }

  if (request !== panelRequest) return; // closed, or another stock was opened meanwhile
  openPanel(tickerHistoryHTML(h));

  const panel = $('#deepdive');
  // [data-date] now matches only the peak cards and the explicit jump buttons —
  // NOT the rows. Jumping navigates the whole dashboard away from this panel,
  // which is the disruptive action; the row is reserved for the cheap one.
  panel.querySelectorAll('[data-date]').forEach((el) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      jumpToDay(el.dataset.date, h.ticker);
    })
  );
  panel.querySelectorAll('.th-sugg-btn').forEach((el) =>
    el.addEventListener('click', () => openTickerHistory(el.dataset.ticker))
  );
  // Row click shows the comparison in place. The previous shape — row jumps,
  // small button compares — put the primary action in an 8th column of a table
  // inside a 460px panel with overflow-x:auto, i.e. behind a horizontal
  // scrollbar, so every click landed on the row and navigated away instead.
  const byDate = new Map((h.appearances || []).map((r) => [r.scan_date, r]));
  // Without the series the comparison still works, with the split check only.
  const seriesReady = fetch(`/api/signal-series?ticker=${encodeURIComponent(h.ticker)}`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const pick = async (el) => {
    panel.querySelectorAll('.th-row').forEach((r) => r.classList.remove('is-picked'));
    el.classList.add('is-picked');
    const series = await seriesReady;
    if (!el.isConnected) return; // the panel moved on while loading
    renderSinceSignal(byDate.get(el.dataset.pick), h.latest_price, h.latest_price_date, series);
  };
  panel.querySelectorAll('.th-row').forEach((el) => {
    el.addEventListener('click', () => pick(el));
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return; // Enter on the jump button inside the row belongs to it
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(el); }
    });
  });
}

/**
 * Jump the whole dashboard to one day with the ticker pre-filtered.
 * Near-tier rows are revealed on the way in: the ticker may well have been a
 * near signal that day, and it would otherwise land on an empty table.
 * @param {string} date
 * @param {string} ticker
 */
async function jumpToDay(date, ticker) {
  if (!date) return;
  closeDeepDive();
  clearFilters(); // one left over from the previous view would hide the row we jump to
  $('#search').value = ticker;
  showNear = true;
  $('#f-near').checked = true;
  // selectDay is a no-op when the day is already loaded — re-render for the
  // new search filter instead. The calendar popover re-syncs when it opens.
  switchTab('signals');
  if (date === selectedDate && !dayError) { renderChips(); renderTable(); } else selectDay(date);
  $('#btn-date-picker').focus(); // the button that led here may be on a screen now hidden
}

/* ─── Day selection ───────────────────────────────────────────────────────── */

async function selectDay(date) {
  if (date === selectedDate && !dayError) return;
  selectedDate = date;
  dayError = null;
  dayLoading = true;
  allRows = [];
  const request = ++dayRequest;

  // Update date picker button label
  $('#selected-date').textContent = fmtDate(date);

  // Update nav button states
  updateNavButtons();

  // The bases tab follows the top date: the latest weekly scan on or before it.
  if (activeTab === 'bases') window.loadBases?.(date);
  renderMarket();

  renderTable();
  updatePageBar();
  let rows = [];
  let error = null;
  try {
    const d = encodeURIComponent(date);
    const url = date ? `/api/signals?from=${d}&to=${d}` : '/api/signals';
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    rows = await resp.json();
  } catch (err) {
    console.error('signals load failed', err);
    error = 'לא הצלחנו לטעון את הנתונים. רענן את הדף, ואם זה חוזר התחבר מחדש.';
  }

  await window.subSectorsReady; // never rejects; labels must be there on the first draw
  if (request !== dayRequest) return; // another day was chosen meanwhile
  dayLoading = false;
  dayError = error;
  allRows = rows;
  renderChips();
  renderTable();
  updatePageBar();
}

/* ─── Page title and line under it ────────────────────────────────────────── */

/** Format an ISO run timestamp for display in Israel time, e.g. "23:15 07.07". */
function fmtRunTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('he-IL', {
    timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('hour')}:${g('minute')} ${g('day')}.${g('month')}`;
}

/** Calendar days without a new scan before the header says so (long weekends stay quiet). */
const STALE_AFTER_DAYS = 4;

/** Warning for a dashboard that stopped receiving scans, or null. */
function staleNotice() {
  const latest = summaryDays[0] && summaryDays[0].scan_date;
  if (!latest) return null;
  const age = daysBetween(latest, new Date().toISOString().slice(0, 10));
  if (age == null || age <= STALE_AFTER_DAYS) return null;
  const el = document.createElement('span');
  el.className = 'header-stale';
  el.textContent = `הנתונים מ-${fmtDate(latest)}. הסריקה לא רצה מאז`;
  return el;
}

/** "12 איתותים, מתוכם 3 חדשים". Near rows are not signals and are not counted. */
function signalsTitle() {
  const real = allRows.filter((r) => !isNearRow(r));
  const fresh = real.filter(isNew).length;
  const total = real.length === 1 ? 'איתות אחד' : `${real.length} איתותים`;
  if (!fresh || fresh === real.length) return total;
  return `${total}, מתוכם ${fresh === 1 ? 'אחד חדש' : `${fresh} חדשים`}`;
}

function signalsMeta() {
  const s = summaryDays.find((d) => d.scan_date === selectedDate);
  if (!s) return '';
  const run = fmtRunTime(s.last_run);
  return [run ? `הסריקה הסתיימה ב-${run}` : '', `חוזק 80 ומעלה: ${s.rs80 ?? 0}`].filter(Boolean).join(' · ');
}

const PAGES = {
  signals: { title: () => (dayError || dayLoading || !selectedDate ? 'איתותים' : signalsTitle()), meta: signalsMeta, dated: true },
  bases: { title: () => 'בסיסים לקראת פריצה', meta: () => '', dated: true },
  market: {
    title: () => {
      const rows = marketRows();
      return rows.length ? `השוק: ${marketVerdict(rows[rows.length - 1], rows[rows.length - 2]).text}` : 'מצב השוק';
    },
    meta: () => 'המדדים מתארים את השוק ולא מסננים איתותים. הפס מראה איפה המדד נמצא ביחס לעבר שלו, והקצה הצבוע הוא אזור האזהרה.',
    dated: true,
  },
  watchlist: { title: () => 'הרשימות בטריידינג-וויו', meta: () => '' },
  explainer: { title: () => 'איך זה עובד', meta: () => '' },
};

function updatePageBar() {
  const page = PAGES[activeTab];
  $('#page-title').textContent = page.title();
  $('#header-meta').textContent = page.meta();
  $('#date-group').hidden = !page.dated;
  const notice = staleNotice();
  if (notice) $('#header-meta').append(notice);
}

/**
 * The scanned ticker behind a list entry with no signal today. EURONEXT covers several
 * suffixes, so it is looked up among the scanned tickers. Null when it cannot be told
 * apart from a US stock with the same symbol.
 */
function listingOf(entry) {
  if (!entry.exchange) return entry.ticker;
  const suffix = EXCHANGE_SUFFIX[entry.exchange];
  if (suffix) return entry.ticker + suffix;
  const found = tickerIndex.filter((t) => t.ticker.startsWith(`${entry.ticker}.`));
  return found.length === 1 ? found[0].ticker : null;
}

/* ─── Current TradingView watchlist (separate app/branch, read via /api/watchlist) ─ */

async function loadWatchlist() {
  let state = { updatedAt: null, watchlists: {} };
  try {
    const resp = await fetch('/api/watchlist');
    if (resp.ok) state = await resp.json();
  } catch { /* fall through to empty state below */ }

  // The list is additive — a ticker can sit there for up to 14 days without
  // being re-flagged. Pull the LATEST scan day (not the date-picker selection,
  // which this tab is independent of) so each row can say whether the radar
  // still fires on it today.
  let todayRows = null;
  const todayDate = summaryDays[0] ? summaryDays[0].scan_date : null;
  if (todayDate) {
    try {
      const td = encodeURIComponent(todayDate);
      const resp = await fetch(`/api/signals?from=${td}&to=${td}`);
      if (resp.ok) todayRows = await resp.json();
    } catch { /* status column degrades to "—" below */ }
  }

  renderWatchlist(state, todayRows, todayDate);
}

/**
 * Resolve a watchlist entry to its row in the latest scan, if the radar flagged
 * it again today. Exchange-aware so a foreign listing never matches its US
 * namesake (and vice versa).
 * @param {{ticker: string, exchange?: string}} entry
 * @param {Map<string, object>} byTicker - D1 ticker (upper) → row
 * @param {Map<string, Array<object>>} byBase - base symbol (upper) → rows
 * @returns {object|null}
 */
function matchTodayRow(entry, byTicker, byBase) {
  const base = (entry.ticker || '').toUpperCase();
  if (!base) return null;

  // No exchange tag = US listing: only an exact, suffix-less match counts.
  if (!entry.exchange) return byTicker.get(base) || null;

  const suffix = EXCHANGE_SUFFIX[entry.exchange];
  if (suffix) return byTicker.get(base + suffix) || null;

  // Unknown/ambiguous tag (EURONEXT → .PA or .AS): any non-US listing wins.
  const candidates = byBase.get(base) || [];
  return candidates.find((r) => r.ticker.includes('.')) || null;
}

/** Whole calendar days between two ISO dates (yyyy-mm-dd). */
function daysBetween(fromIso, toIso) {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function renderWatchlist(state, todayRows, todayDate) {
  const meta = $('#watchlist-meta');
  const wrap = $('#watchlist-sections');
  const names = Object.keys(state.watchlists || {});

  if (!state.updatedAt || names.length === 0) {
    meta.textContent = 'לא ניתן לטעון כרגע. נסה שוב מאוחר יותר.';
    wrap.innerHTML = '';
    return;
  }

  const statusHead = todayRows ? `בסריקה של ${dateHTML(todayDate)}` : 'בסריקה האחרונה';
  meta.innerHTML = `סונכרנו לאחרונה ב-${dateHTML(state.updatedAt)}. מניה יורדת אחרי 14 יום בלי איתות חדש, או אם ירדה 8% מתחת למחיר האיתות`;

  // Lookups for "did the radar flag it again today?"
  const byTicker = new Map();
  const byBase = new Map();
  for (const r of todayRows || []) {
    const t = (r.ticker || '').toUpperCase();
    if (!t) continue;
    byTicker.set(t, r);
    const base = t.split('.')[0];
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push(r);
  }

  const hits = new Map();
  wrap.innerHTML = names.map((name) => {
    const rows = [...(state.watchlists[name] || [])].sort(
      (a, b) => b.signalDate.localeCompare(a.signalDate)
    );
    const [title, note] = LIST_NAMES.find(([key]) => name.endsWith(key))?.slice(1) ?? [name, ''];
    const body = rows.map((r) => {
      // A sync after midnight can date an entry one day past the scan.
      const days = todayDate ? daysBetween(r.signalDate, todayDate) : null;
      const hit = todayRows ? matchTodayRow(r, byTicker, byBase) : null;
      const full = hit ? hit.ticker : listingOf(r);
      if (hit) hits.set(full, hit);
      const status = !todayRows ? '—' : hit
        ? `<b class="num-up">איתות חדש</b> ${badgeHTML((hit.signal || '').trim())}`
        : '<span class="is-muted">אין איתות חדש</span>';
      return `
        <tr>
          <td>${full ? `<button type="button" class="tk-link" data-ticker="${esc(full)}">${ltr(esc(r.ticker))}</button>` : ltr(esc(r.ticker), 'tk')}</td>
          <td>${dateHTML(r.signalDate)}</td>
          <td>${days == null ? '—' : Math.max(0, days)}</td>
          <td>${status}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="4" class="is-muted">ריק כרגע</td></tr>';
    return `
      <section class="list-section">
        <h2>${esc(title)} <span class="count">${rows.length}</span></h2>
        <p class="hint">${note ? `${esc(note)} · ` : ''}<bdi dir="ltr">${esc(name)}</bdi></p>
        <div class="list-wrap">
          <table class="list-table">
            <thead><tr><th scope="col">מניה</th><th scope="col">איתות ראשון</th><th scope="col">ימים ברשימה</th><th scope="col">${statusHead}</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </section>`;
  }).join('');

  // Flagged again today: the full card. Otherwise: everything the radar has on it.
  wrap.querySelectorAll('.tk-link').forEach((b) => b.addEventListener('click', () => {
    const hit = hits.get(b.dataset.ticker);
    if (hit) openDeepDive(hit, b); else openTickerHistory(b.dataset.ticker);
  }));
}

/** End of the list's real TradingView name → [name shown, what it is for]. */
const LIST_NAMES = [
  ['Breakouts', 'פריצות', 'מניות להסתכל עליהן היום'],
  ['Near', 'קרובות לפריצה', 'עד 2% מרמת הפריצה'],
];

/* ─── Tab switching ───────────────────────────────────────────────────────── */

const TABS = ['signals', 'bases', 'market', 'watchlist', 'explainer'];

function switchTab(name) {
  activeTab = name;
  for (const t of TABS) {
    const active = t === name;
    $(`#tab-${t}`).setAttribute('aria-selected', active);
    $(`#tab-${t}`).tabIndex = active ? 0 : -1;
    $(`#view-${t}`).hidden = !active;
  }
  window.scrollTo(0, 0);
  updatePageBar();
  if (name === 'bases') window.loadBases?.(selectedDate);
  if (name === 'market') renderMarketCharts(); // a chart needs a visible box to size itself
}

/* ─── Boot ────────────────────────────────────────────────────────────────── */

/** Open or close the side menu (wide screens only) and remember the choice in this browser. */
function setMenu(open) {
  const btn = $('#btn-menu');
  $('.side').classList.toggle('is-closed', !open);
  btn.setAttribute('aria-expanded', open);
  btn.firstElementChild.textContent = open ? 'chevron_right' : 'chevron_left';
  btn.lastElementChild.textContent = open ? 'סגור תפריט' : 'פתח תפריט';
  document.querySelectorAll('.side .tab').forEach((b) => { b.title = open ? '' : b.lastChild.textContent; });
  try { localStorage.setItem('menu', open ? 'open' : 'closed'); } catch { /* storage blocked: the choice lasts until a reload */ }
}

async function boot() {
  let menu = null;
  try { menu = localStorage.getItem('menu'); } catch { /* storage blocked */ }
  if (menu === 'closed') setMenu(false);

  // Wire filter controls
  ['#search', '#f-region', '#f-stage2', '#f-grad', '#f-hide4'].forEach((sel) =>
    $(sel).addEventListener('input', renderTable)
  );

  // Enter in the search box = cross-day ticker lookup, not a day filter.
  $('#search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      openTickerHistory($('#search').value);
    }
  });
  $('#btn-ticker-history').addEventListener('click', () => openTickerHistory($('#search').value));

  // Near-tier watchlist toggle
  $('#f-near').addEventListener('change', () => {
    showNear = $('#f-near').checked;
    renderTable();
  });

  // Near-tier toggle button — load/collapse, kept in sync with the checkbox
  $('#btn-show-more').addEventListener('click', () => {
    showNear = !showNear;
    $('#f-near').checked = showNear;
    renderTable();
  });

  // Chart panels — expand to a larger modal view
  $('#btn-expand-wr').addEventListener('click', (e) => openChartModal('wr', e.currentTarget));
  $('#btn-expand-mc').addEventListener('click', (e) => openChartModal('mc', e.currentTarget));
  $('#btn-close-chart-modal').addEventListener('click', closeChartModal);
  $('#chart-modal-overlay').addEventListener('click', closeChartModal);

  // One tab stop for the menu; arrows, Home and End move inside it.
  for (const t of TABS) $(`#tab-${t}`).addEventListener('click', () => switchTab(t));
  $('#tabs').addEventListener('keydown', (e) => {
    const at = TABS.indexOf(activeTab);
    const to = {
      ArrowDown: at + 1, ArrowLeft: at + 1, ArrowUp: at - 1, ArrowRight: at - 1, Home: 0, End: TABS.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length];
    switchTab(next);
    $(`#tab-${next}`).focus();
  });
  $('#btn-menu').addEventListener('click', () => setMenu($('#btn-menu').getAttribute('aria-expanded') !== 'true'));
  $('#market-strip').addEventListener('click', () => { switchTab('market'); $('#tab-market').focus(); });

  // Signal chips, sorting and the extra filters
  $('#signal-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) setSignalFilter(chip.dataset.signal);
  });
  $('#sort').innerHTML = COLS.filter(([k]) => k !== 'signals').map(([k, label]) => `<option value="${k}">מיון: ${label}</option>`).join('');
  $('#sort').addEventListener('change', () => { sortKey = ''; setSort($('#sort').value); });
  $('#names-body').innerHTML = [
    ...Object.values(SIGNAL_META).map((m) => [m.label, m.code]),
    ...COLS.filter(([, , code]) => code).map(([, label, code]) => [label, code]),
    ['רמת הפריצה', 'Pivot'], ['מרחק מהשיא השנתי', 'ATH%'], ['ציון', 'Score'], ['בוגרות', 'Graduated'],
  ].map(([label, code]) => `<tr><td>${label}</td><td dir="ltr">${code}</td></tr>`).join('');
  $('#btn-sort-dir').addEventListener('click', () => setSort(sortKey));
  $('#grid-head').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    setSort(b.dataset.k);
    $(`#grid-head [data-k="${b.dataset.k}"]`).focus(); // the header was redrawn
  });
  $('#btn-more').addEventListener('click', () => {
    const box = $('#more-filters');
    box.hidden = !box.hidden;
    $('#btn-more').setAttribute('aria-expanded', !box.hidden);
  });
  $('#btn-clear').addEventListener('click', () => {
    clearFilters();
    renderChips();
    renderTable();
    $('#search').focus(); // the button hides itself
  });
  $('#f-all-cols').addEventListener('change', () => { allColumns = $('#f-all-cols').checked; renderTable(); });

  // Calendar popover — open/close
  $('#btn-date-picker').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleCalPopover();
  });

  // Month navigation
  $('#cal-prev-month').addEventListener('click', () => shiftCalMonth(-1));
  $('#cal-next-month').addEventListener('click', () => shiftCalMonth(1));
  $('#cal-grid').addEventListener('keydown', onCalKey);
  $('#cal-grid').addEventListener('click', (e) => {
    const cell = e.target.closest('.cal-day[data-date]');
    if (!cell) return;
    closeCalPopover();
    $('#btn-date-picker').focus();
    selectDay(cell.dataset.date);
  });

  // Prev/next day arrows
  $('#btn-prev-day').addEventListener('click', () => stepDay(-1));
  $('#btn-next-day').addEventListener('click', () => stepDay(1));

  // Close popover on outside click
  document.addEventListener('click', (e) => {
    const popover = $('#cal-popover');
    // composedPath: a click that redraws the calendar has already detached its own target.
    if (!popover.hidden && !e.composedPath().includes($('#date-group'))) {
      closeCalPopover();
    }
  });

  // Close popover on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const popover = $('#cal-popover');
      if (!popover.hidden) {
        closeCalPopover();
        $('#btn-date-picker').focus();
      }
    }
  });

  showState('טוען נתוני היסטוריה…');

  try {
    const resp = await fetch('/api/summary');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    summaryDays = await resp.json();
  } catch (err) {
    console.error('summary load failed', err);
    noData('טעינת הנתונים נכשלה. רענן את הדף, ואם זה חוזר התחבר מחדש.');
    return;
  }

  if (!summaryDays.length) {
    noData('אין נתונים זמינים');
    return;
  }

  buildSummaryIndex();

  // Initialize calendar view month to the latest data day
  const latestDate = summaryDays[0].scan_date;
  const parts = latestDate.split('-');
  calViewYear  = parseInt(parts[0], 10);
  calViewMonth = parseInt(parts[1], 10) - 1;

  // Select most recent day (index 0 = newest first per API contract)
  await selectDay(latestDate);

  loadMarketContext();

  // Global, not per day. The lists use the index to tell listings apart.
  await loadTickerIndex();
  loadWatchlist();
}

/** Nothing can load without the list of days: every screen says so instead of "loading". */
function noData(msg) {
  showState(msg);
  $('#market-empty').textContent = msg;
  $('#watchlist-meta').textContent = msg;
}

/* ─── Market state: the strip on the signals screen and its own screen ────── */

const pctSign = (v, d) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}%`;

/** Percentile at or beyond which a gauge is drawn as warning. Mirrors WARN_PCT. */
const MC_WARN_PCT = 90;

/**
 * The gauges in display order. `key` is the scored series, `warnHigh` says which end of its
 * own history is the warning: both MUST agree with GAUGES in dashboard/src/marketContext.ts,
 * which computes warn_count. `words` run from fine to warning; `opposite` names the far end
 * where that is stress too, not "fine".
 * magKey/magMode: the series behind the 1 and 3 month trend, as a relative change ('pct')
 * or in percentage points ('pp') when the value is itself a percentage.
 */
const MC_GAUGES = [
  {
    key: 'spx_dist_sma150', warnHigh: true, name: 'מרחק מהממוצע',
    sub: 'כמה מדד ה-S&P 500 מתוח מעל הממוצע של 150 יום',
    words: ['תקין', 'מתוח', 'מתוח מאוד'],
    // The trend follows the index itself; the change of a distance reads as a jumpy +40%.
    magKey: 'spx_close', magMode: 'pct',
    value: (r) => pctSign(r.spx_dist_sma150, 1),
    opposite: (r) => (r.spx_dist_sma150 < 0 ? 'מתחת למגמה' : 'חלש מהרגיל'),
  },
  {
    key: 's5fi', warnHigh: true, name: 'רוחב השוק',
    sub: 'כמה מניות במדד נמצאות מעל הממוצע של 50 יום',
    // Warns on the HIGH end: saturated breadth came before tops.
    words: ['תקין', 'גבוה', 'גבוה מאוד'],
    magKey: 's5fi', magMode: 'pp',
    value: (r) => `${r.s5fi.toFixed(1)}%`,
    more: (r) => (r.s5th == null ? '' : `מעל ממוצע 200 יום: ${ltr(`${r.s5th.toFixed(1)}%`)}`),
    opposite: () => 'רוחב חלש',
  },
  {
    key: 'rsp_slope21', warnHigh: false, name: 'המניה הממוצעת',
    sub: 'שינוי בחודש כשכל המניות במדד שוקלות אותו דבר',
    words: ['תקין', 'נחלשת', 'חלשה מאוד'],
    magKey: 'rsp_close', magMode: 'pct',
    value: (r) => pctSign(r.rsp_slope21, 2),
  },
  {
    key: 'vix', warnHigh: false, name: 'פחד בשוק',
    sub: 'מדד התנודתיות VIX',
    // Warns on the LOW end: complacency, not panic.
    words: ['רגיל', 'רגוע מדי', 'שאננות'],
    magKey: 'vix', magMode: 'pct',
    value: (r) => r.vix.toFixed(1),
    opposite: () => 'פחד גבוה',
  },
  {
    key: 'xlp_spx_slope21', warnHigh: true, name: 'מעבר להגנה',
    sub: 'מניות צריכה בסיסית מול השוק, שינוי בחודש',
    words: ['אין מעבר', 'מתחיל מעבר', 'מעבר להגנה'],
    magKey: 'xlp_spx_ratio', magMode: 'pct',
    value: (r) => pctSign(r.xlp_spx_slope21, 2),
  },
  {
    key: 'xly_xlp_slope21', warnHigh: false, name: 'תיאבון לסיכון',
    sub: 'מניות מותרות מול צריכה בסיסית, שינוי בחודש',
    words: ['חיובי', 'מתהפך', 'שלילי'],
    magKey: 'xly_xlp_ratio', magMode: 'pct',
    value: (r) => pctSign(r.xly_xlp_slope21, 2),
  },
];

/** Our own two series: scored the same way, reported beside the six and never counted in them. */
const MC_OWN = [
  {
    key: 'universe_breadth', warnHigh: true, name: 'רוחב המניות שלנו',
    sub: 'כמה מהמניות שאנחנו סורקים נמצאות מעל הממוצע של 50 יום',
    words: ['תקין', 'גבוה', 'גבוה מאוד'],
    value: (r) => `${r.universe_breadth.toFixed(1)}%`,
    more: (r) => (r.universe_breadth_n == null ? '' : `מתוך ${Number(r.universe_breadth_n)} מניות`),
  },
  {
    // A large positive gap = the index is fine while our own names are not.
    key: 'breadth_spread', warnHigh: true, name: 'הפער מול המדד',
    sub: 'רוחב השוק פחות רוחב המניות שלנו, בנקודות אחוז',
    words: ['תקין', 'המניות שלנו מפגרות', 'פער גדול'],
    value: (r) => `${r.breadth_spread > 0 ? '+' : ''}${r.breadth_spread.toFixed(1)}`,
    more: (r) => (r.breadth_spread > 0 ? 'המניות שלנו מפגרות אחרי המדד' : 'המניות שלנו מובילות על המדד'),
  },
];

/** Depth into the gauge's own warning end, 0-100. Null when it is not scored yet. */
function mcExtremity(row, g) {
  const p = row.pct ? row.pct[g.key] : null;
  if (p == null) return null;
  return g.warnHigh ? p : 100 - p;
}

/** One word and a severity for a gauge: calm, watch, hot or unscored. */
function gaugeStatus(row, g) {
  const e = mcExtremity(row, g);
  if (e == null || row[g.key] === null) return { word: 'טרם נמדד', cls: 'unscored' };
  if (g.opposite && e <= 100 - MC_WARN_PCT) return { word: g.opposite(row), cls: 'watch', opposite: true };
  const lvl = e >= MC_WARN_PCT ? 2 : e >= 70 ? 1 : 0;
  return { word: g.words[lvl], cls: ['calm', 'watch', 'hot'][lvl] };
}

/**
 * Whether the index broke its support. Two states, no percentile. Compared with the PREVIOUS
 * day's support: today's is picked from below today's close, so it can never read as broken.
 */
function structureStatus(row, prev) {
  if (row.spx_close == null || prev?.spx_support == null) return { word: 'טרם נמדד', cls: 'unscored' };
  return row.spx_close >= prev.spx_support ? { word: 'שלם', cls: 'calm' } : { word: 'נשבר', cls: 'hot' };
}

/**
 * The one-line verdict. The 2026-08-24 backtest showed warn_count has no predictive lift while
 * single-gauge extremes ran 3-5x the base rate, so the line names the most extreme gauge and
 * never only the count.
 */
function marketVerdict(row, prev) {
  const panic = (v) => v != null && v <= -80;
  const scored = [...MC_GAUGES, ...MC_OWN]
    .map((g) => ({ g, e: mcExtremity(row, g), st: gaugeStatus(row, g) }))
    .filter((x) => x.e != null)
    .sort((a, b) => b.e - a.e);
  const top = scored[0];
  const named = top && top.e >= MC_WARN_PCT ? `${top.g.name}: ${top.st.word}` : '';
  const stressed = scored.find((x) => x.st.opposite);
  const broken = structureStatus(row, prev).cls === 'hot';

  if (panic(row.spy_wr_1w) || panic(row.qqq_wr_1w)) return { cls: 'hot', text: 'פאניקה בטווח השבועי' };
  if ((row.warn_count ?? 0) >= 2) return { cls: 'hot', text: named || 'כמה מדדים באזהרה' };
  if (broken) return { cls: 'hot', text: 'המדד שבר את רמת התמיכה' };
  if (panic(row.spy_wr_1d) || panic(row.qqq_wr_1d)) return { cls: 'watch', text: 'פאניקה בטווח היומי' };
  if (named) return { cls: 'watch', text: named };
  // Nothing scored: a young series, or an all-null row from a day the fetch failed.
  // Never call that "fine": it would claim a calm nobody measured.
  if (row.warn_count == null || !top) return { cls: 'unscored', text: 'טרם נמדד, אין עדיין מספיק היסטוריה' };
  if (stressed) return { cls: 'watch', text: `${stressed.g.name}: ${stressed.st.word}` };
  return { cls: 'calm', text: 'תקין' };
}

/** Change of the series behind a gauge over 1 month (21 rows) and 3 months (63 rows). */
function trendHTML(rows, { magKey, magMode }) {
  if (!magKey) return '';
  const now = rows[rows.length - 1][magKey];
  const part = (back, label) => {
    const was = rows[rows.length - 1 - back]?.[magKey];
    if (now == null || !was) return '';
    const d = magMode === 'pp' ? now - was : ((now - was) / Math.abs(was)) * 100;
    return `${label} ${ltr(`${d > 0 ? '+' : ''}${d.toFixed(1)}${magMode === 'pp' ? '' : '%'}`)}`;
  };
  const parts = [part(21, 'חודש'), part(63, '3 חודשים')].filter(Boolean);
  return parts.length ? `${magMode === 'pp' ? 'שינוי בנקודות אחוז' : magKey === 'vix' ? 'שינוי' : 'שינוי המחיר'}: ${parts.join(', ')}` : '';
}

/** One gauge row: name, value, position in its own history (0-100 from the right) and a word. */
function gaugeHTML({ name, sub, value, at, zone, bar, status, notes = [] }) {
  const small = [sub, ...notes].filter(Boolean).map((t) => `<small>${t}</small>`).join('');
  return `
    <li>
      <span><b>${name}</b>${small}</span>
      <b class="g-value">${value == null ? '—' : ltr(value)}</b>
      ${at == null ? '<span></span>' : `<span class="pct pct--${zone}" role="img" aria-label="${bar}"><i style="inset-inline-start:${Math.min(100, Math.max(0, at)).toFixed(1)}%"></i></span>`}
      <span class="mcs-pill mcs-pill--${status.cls}">${status.word}</span>
    </li>`;
}

function scoredGaugeHTML(rows, g) {
  const row = rows[rows.length - 1];
  const p = row.pct?.[g.key];
  const has = row[g.key] != null;
  return gaugeHTML({
    name: g.name,
    sub: g.sub,
    value: has ? g.value(row) : null,
    at: p,
    zone: g.warnHigh ? 'high' : 'low',
    bar: p == null ? '' : `גבוה מ-${Math.round(p)}% מהימים בעבר`,
    status: gaugeStatus(row, g),
    notes: has ? [g.more?.(row), trendHTML(rows, g)] : [],
  });
}

function structureHTML(row, prev) {
  const s = prev?.spx_support;
  return gaugeHTML({
    name: 'מבנה המחיר',
    sub: 'המרחק של המדד מרמת התמיכה של אתמול',
    value: row.spx_close != null && s ? pctSign((row.spx_close / s - 1) * 100, 1) : null,
    status: structureStatus(row, prev),
    notes: [s ? `התמיכה: ${ltr(Math.round(s).toLocaleString('en-US'))}` : ''],
  });
}

const WR_ROWS = [
  ['spy_wr_1w', 'S&P 500, שבועי'], ['spy_wr_1d', 'S&P 500, יומי'],
  ['qqq_wr_1w', 'נאסד"ק 100, שבועי'], ['qqq_wr_1d', 'נאסד"ק 100, יומי'],
];
function wrHTML(row, [key, name]) {
  const v = row[key];
  const status = v == null ? { word: 'טרם נמדד', cls: 'unscored' }
    : v <= -80 ? { word: 'פאניקה', cls: 'hot' }
      : v >= -20 ? { word: 'מתוח למעלה', cls: 'watch' } : { word: 'רגיל', cls: 'calm' };
  return gaugeHTML({
    name: esc(name), value: v == null ? null : v.toFixed(0), at: v == null ? null : 100 + v, zone: 'both',
    bar: v == null ? '' : `${v.toFixed(0)} בסולם שבין מינוס 100 לאפס`, status,
  });
}

/** Market rows up to the chosen day, so an old day never shows today's market. */
const marketRows = () => marketContextRows.filter((r) => !selectedDate || r.scan_date <= selectedDate);

function renderMarket() {
  const rows = marketRows();
  const row = rows[rows.length - 1];
  $('#market-strip').hidden = !row;
  $('#market-body').hidden = !row;
  $('#market-empty').hidden = !!row;
  $('#market-empty').textContent = marketFailed ? 'טעינת מצב השוק נכשלה. רענן את הדף.' : 'אין נתוני שוק לתאריך הזה.';
  if (activeTab === 'market') updatePageBar();
  if (!row) return;

  const prev = rows[rows.length - 2];
  const verdict = marketVerdict(row, prev);
  $('#mc-status').textContent = verdict.text;
  $('#mc-status').className = `mc-status mc-status--${verdict.cls}`;
  $('#mc-dots').innerHTML = MC_GAUGES.map((g) => `<span class="${(mcExtremity(row, g) ?? 0) >= MC_WARN_PCT ? 'is-on' : ''}"></span>`).join('');
  const n = row.warn_count;
  $('#mc-warncount').textContent = n == null ? 'צריך 60 ימי מסחר כדי למדוד'
    : n === 0 ? `אין אזהרות ב-${MC_GAUGES.length} המדדים`
      : `${n === 1 ? 'מדד אחד' : `${n} מדדים`} מתוך ${MC_GAUGES.length} באזהרה`;

  $('#mc-gauges').innerHTML = MC_GAUGES.map((g) => scoredGaugeHTML(rows, g)).join('') + structureHTML(row, prev);
  $('#wr-gauges').innerHTML = WR_ROWS.map((w) => wrHTML(row, w)).join('');
  $('#own-wrap').hidden = row.universe_breadth == null;
  $('#own-gauges').innerHTML = MC_OWN.map((g) => scoredGaugeHTML(rows, g)).join('');
  $('#mc-note').innerHTML = `נתוני השוק מ-${dateHTML(row.scan_date)}, על בסיס ${rows.length} ימי מסחר.`;
  if (activeTab === 'market') renderMarketCharts();
}

/** Silent on an empty series; a failure is said on the market screen, and the strip stays hidden. */
async function loadMarketContext() {
  try {
    const resp = await fetch('/api/market-context');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const rows = await resp.json();
    marketContextRows = Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.error('market context load failed', err);
    marketFailed = true;
  }
  renderMarket();
}

/* Market charts. Canvas text inherits the page's right-to-left direction, so every number
 * carries a left-to-right mark; without it a tick reads "20-". */
const mark = (text) => `\u200E${text}`;
const seriesLine = (label, data, color, extra = {}) => ({
  label, data, borderColor: color, backgroundColor: 'transparent', borderWidth: 1.8, pointRadius: 0, spanGaps: true, tension: 0.2, ...extra,
});
const bandLine = (label, level, color, n) => ({
  label, data: Array(n).fill(level), borderColor: color, borderDash: [4, 4], borderWidth: 1, pointRadius: 0,
});

const MARKET_CHARTS = {
  wr: {
    title: 'S&P 500 ונאסד"ק 100 בטווח השבועי',
    min: -100, max: 0, unit: '',
    datasets: (rows) => [
      seriesLine('S&P 500', rows.map((r) => r.spy_wr_1w ?? null), '#5aa0ff'),
      seriesLine('נאסד"ק 100', rows.map((r) => r.qqq_wr_1w ?? null), '#ff9f45'),
      bandLine(`מתוח למעלה, ${mark('-20')}`, -20, '#a9b2c4', rows.length),
      bandLine(`פאניקה, ${mark('-80')}`, -80, '#f87171', rows.length),
    ],
  },
  mc: {
    title: 'רוחב השוק מול המניות שלנו',
    min: 0, max: 100, unit: '%',
    // Two lines with the gap shaded: the gap says how much, the lines say which side moves.
    datasets: (rows) => [
      seriesLine('רוחב השוק', rows.map((r) => r.s5fi ?? null), '#5aa0ff'),
      seriesLine('המניות שלנו', rows.map((r) => r.universe_breadth ?? null), '#ff9f45', { backgroundColor: 'rgba(255, 159, 69, 0.16)', fill: { target: 0 } }),
    ],
    after: (row) => (row?.breadth_spread == null ? '' : `פער: ${mark((row.breadth_spread > 0 ? '+' : '') + row.breadth_spread.toFixed(1))} נקודות אחוז`),
  },
};
/** Live Chart.js instances by canvas id. */
const liveCharts = {};

function drawMarketChart(kind, canvasId) {
  liveCharts[canvasId]?.destroy();
  if (typeof Chart === 'undefined') return;
  const { min, max, unit, datasets, after } = MARKET_CHARTS[kind];
  const rows = marketRows();
  const font = { size: 13, family: '"IBM Plex Sans Hebrew", system-ui, sans-serif' };
  const ticks = { font, color: '#a9b2c4' };
  liveCharts[canvasId] = new Chart(document.getElementById(canvasId), {
    type: 'line',
    data: { labels: rows.map((r) => mark(fmtDate(r.scan_date).replace(/\.20(\d\d)$/, '.$1'))), datasets: datasets(rows) },
    options: {
      // Not for taste: Chart.js animates from the scale's base through requestAnimationFrame, and
      // when those frames do not fire the canvas stays blank while reporting a full dataset
      // (reproduced 2026-08-24 at 460px).
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        y: { min, max, ticks: { ...ticks, callback: (v) => mark(v + unit) }, grid: { color: '#282e39' } },
        x: { ticks: { ...ticks, maxTicksLimit: 6, maxRotation: 0 }, grid: { display: false } },
      },
      plugins: {
        legend: { rtl: true, labels: { boxWidth: 12, font, color: '#a9b2c4' } },
        tooltip: {
          rtl: true, titleFont: font, bodyFont: font, footerFont: font,
          callbacks: {
            label: (c) => `${c.dataset.label}: ${mark(c.parsed.y == null ? '—' : c.parsed.y.toFixed(1) + unit)}`,
            footer: (items) => after?.(rows[items[0]?.dataIndex]) ?? '',
          },
        },
      },
    },
  });
}

/** Runs only while the screen is visible: a chart built in a hidden box is 0 by 0 and stays blank. */
function renderMarketCharts() {
  const rows = marketRows();
  $('#wr-chart-wrap').hidden = !rows.some((r) => r.spy_wr_1w != null || r.qqq_wr_1w != null);
  $('#mc-chart-wrap').hidden = !rows.some((r) => r.breadth_spread != null);
  if (!$('#wr-chart-wrap').hidden) drawMarketChart('wr', 'wr-chart');
  if (!$('#own-wrap').hidden && !$('#mc-chart-wrap').hidden) drawMarketChart('mc', 'mc-chart');
}

function openChartModal(kind, opener) {
  const modal = $('#chart-modal');
  $('#chart-modal-title').textContent = MARKET_CHARTS[kind].title;
  modal.hidden = false;
  $('#chart-modal-overlay').hidden = false;
  document.body.style.overflow = 'hidden';
  drawMarketChart(kind, 'chart-modal-canvas');
  modal._escHandler = (e) => { if (e.key === 'Escape') closeChartModal(); };
  document.addEventListener('keydown', modal._escHandler);
  captureDialogFocus(modal, opener);
}

boot();
