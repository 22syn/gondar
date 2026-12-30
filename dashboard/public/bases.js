/* "בסיסים" tab — weekly base-before-breakout scan (Weinstein / Minervini / O'Neil).
 * Data: /api/base-scan, written once a week (Saturday evening) from
 * scripts/base-scan. A separate method from the daily signals: own API, own tables.
 * Charts are drawn by candles.js. Exposes window.loadBases(), called on tab open. */
(function () {
  'use strict';

  const root = () => document.getElementById('bases-root');
  let loaded = false;
  let currentDate = null;
  let currentRows = [];
  let opener = null;
  let seriesByTicker = {};
  let seriesFailed = false;
  const LOAD_FAILED = 'טעינת הגרף נכשלה. נסה לרענן.';
  const NO_DATA = 'אין נתוני גרף לסריקה הזו.';
  let lastData = null;
  let view = 'charts';

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  const num = (v, d = 2) => (v == null || Number.isNaN(Number(v)) ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
  const pct = (v, signed) => (v == null ? '—'
    : (signed && Number(v) > 0 ? '+' : '') + Number(v).toFixed(1) + '%');
  const yesNo = (v) => (v ? 'כן' : 'לא');
  const BREAKOUT_VOL_MIN = 1.5; // same threshold as scripts/base-scan/scan.py
  const UPTREND_NOTE = 'עלייה של 30%+ לפני הבסיס'; // same text as scan.py PRIOR_UPTREND_NOTE
  const uptrendTag = (r) => (String(r.notes || '').includes(UPTREND_NOTE)
    ? `<p class="bs-tags"><span class="bs-tag">${esc(UPTREND_NOTE)}</span></p>` : '');
  const MA10 = '#2ad4c0';
  const MA30 = '#ff6b35';
  const key = (color, label) => `<span><i style="background:${color}"></i>${label}</span>`;
  const legend = (big) => `<p class="chart-legend">${big ? key(MA10, 'ממוצע 10 שבועות') : ''}${key(MA30, 'ממוצע 30 שבועות')}`
    + `<span>כל נר הוא שבוע${big ? '. עמודות למטה: נפח' : ''}</span></p>`;
  const shortDate = (iso) => String(iso).split('-').reverse().join('.');

  function ltr(text) { return `<bdi dir="ltr">${esc(text)}</bdi>`; }

  function distClass(v) {
    if (v == null) return '';
    return Number(v) >= 0 ? 'num-up' : '';
  }

  function stageCell(stage) {
    const good = stage === '2A' || stage === '2';
    return `<span class="${good ? 'num-up' : ''}">${esc(stage ?? '—')}</span>`;
  }

  function flags(r) {
    const out = [];
    if (r.deep) out.push('בסיס עמוק');
    if (r.stop_wide) out.push('סיכון גבוה מדי');
    if (r.low_liquidity) out.push('נזילות נמוכה');
    return out;
  }

  function stopCell(r) {
    return `${ltr(num(r.stop))} (${ltr(r.stop_pct == null ? '—' : Number(r.stop_pct).toFixed(1) + '%')})`;
  }

  function lastCols(r, kind) {
    const notes = esc(r.notes || (flags(r).join(' · ')) || '—');
    if (kind === 'partial') {
      return `<td class="bs-warn">${esc(r.filters_failed || '—')}</td><td class="bs-notes">${notes}</td>`;
    }
    if (kind === 'breakout') {
      const bv = r.breakout_vol_ratio;
      const strong = bv != null && Number(bv) >= BREAKOUT_VOL_MIN;
      const cell = bv == null ? '—'
        : `${ltr('×' + Number(bv).toFixed(1))} ${strong ? 'נפח גבוה' : 'נפח חלש, חשד לפריצת שווא'}`;
      return `<td class="${strong ? 'num-up' : 'bs-warn'}">${cell}</td><td class="bs-notes">${notes}</td>`;
    }
    return `<td class="bs-notes">${notes}</td>`;
  }

  function row(r, kind) {
    return `<tr class="bs-row" tabindex="0" data-tk="${esc(r.ticker)}">`
      + `<td class="bs-score">${num(r.score, 0)}</td>`
      + `<td class="tk">${ltr(r.ticker)}${nameLine(r.ticker)}</td>`
      + `<td class="bs-left">${esc(r.sector || '—')}`
      + (window.subSectorOf(r.ticker) ? `<span class="sub-sector">${esc(window.subSectorOf(r.ticker))}</span>` : '')
      + '</td>'
      + `<td>${ltr(num(r.close))}</td>`
      + `<td>${ltr(num(r.pivot))}</td>`
      + `<td class="${distClass(r.dist_pct)}">${ltr(pct(r.dist_pct, true))}</td>`
      + `<td>${num(r.base_weeks, 0)}</td>`
      + `<td>${ltr(pct(r.base_depth_pct, false))}</td>`
      + `<td>${stageCell(r.stage)}</td>`
      + `<td>${yesNo(r.tight)}</td>`
      + `<td>${yesNo(r.dryup)}</td>`
      + `<td>${r.rs_improving ? 'משתפר' : 'חלש'}</td>`
      + `<td>${ltr(r.rvol == null ? '—' : '×' + Number(r.rvol).toFixed(1))}</td>`
      + `<td>${ltr(num(seriesByTicker[r.ticker]?.adv50, 0))}</td>`
      + `<td>${ltr(num(r.buy_pivot))}</td>`
      + `<td>${stopCell(r)}</td>`
      + lastCols(r, kind)
      + '</tr>';
  }

  const HEAD = ['ציון', 'מניה', 'ענף', 'מחיר', 'רמת הפריצה', 'מרחק ממנה', 'אורך בשבועות', 'עומק', 'שלב',
    'התכווצות תנודתיות', 'ייבוש נפח', 'חוזק מול השוק', 'נפח מול הרגיל', 'נפח ממוצע 50 יום', 'מחיר קנייה', 'סטופ'];

  function table(rows, kind, emptyMsg) {
    if (!rows.length) return `<p class="bs-empty">${esc(emptyMsg)}</p>`;
    const extra = kind === 'partial' ? ['התנאי שנכשל', 'הערות']
      : kind === 'breakout' ? ['נפח הפריצה', 'הערות'] : ['הערות'];
    const head = [...HEAD, ...extra].map((h) => `<th scope="col">${esc(h)}</th>`).join('');
    return '<div class="table-wrap"><table class="bs-table">'
      + `<thead><tr>${head}</tr></thead><tbody>${rows.map((r) => row(r, kind)).join('')}</tbody></table></div>`;
  }

  function nameLine(ticker) {
    const name = seriesByTicker[ticker]?.name;
    return name ? `<span class="bs-name" dir="ltr">${esc(name)}</span>` : '';
  }

  function card(r, kind) {
    const bv = r.breakout_vol_ratio;
    const warn = [...flags(r)];
    if (kind === 'partial' && r.filters_failed) warn.push(r.filters_failed);
    if (kind === 'breakout' && bv != null && Number(bv) < BREAKOUT_VOL_MIN) warn.push('נפח פריצה חלש');
    const facts = [
      `בסיס של ${num(r.base_weeks, 0)} שבועות`,
      `עומק ${ltr(pct(r.base_depth_pct, false))}`,
      `סטופ ${stopCell(r)}`,
      kind === 'breakout' && bv != null ? `נפח הפריצה ${ltr('×' + Number(bv).toFixed(1))}` : '',
      `ציון ${num(r.score, 0)}`,
    ].filter(Boolean).join(' · ');
    const body = seriesByTicker[r.ticker]
      ? `<canvas class="bs-canvas" data-chart="${esc(r.ticker)}" role="img" aria-label="גרף שבועי ${esc(r.ticker)}"></canvas>`
      : `<p class="bs-empty">${seriesFailed ? LOAD_FAILED : NO_DATA}</p>`;
    return `<div role="button" class="bs-card bs-row" tabindex="0" data-tk="${esc(r.ticker)}">`
      + `<div class="bs-card-head"><div><b class="tk">${ltr(r.ticker)}</b>${nameLine(r.ticker)}</div><span>${distText(r)}</span></div>`
      + body
      + `<small>${facts}</small>${uptrendTag(r)}`
      + (warn.length ? `<p class="bs-warn">${esc(warn.join(' · '))}</p>` : '')
      + '</div>';
  }

  /** "עוד 2.5% לפריצה" below the level, "מעל רמת הפריצה ב-1.2%" above it. */
  function distText(r) {
    if (r.dist_pct == null) return '';
    const by = ltr(`${Math.abs(Number(r.dist_pct)).toFixed(1)}%`);
    return Number(r.dist_pct) >= 0 ? `<span class="num-up">מעל רמת הפריצה ב-${by}</span>` : `עוד ${by} לפריצה`;
  }

  function cards(rows, kind, emptyMsg) {
    if (!rows.length) return `<p class="bs-empty">${esc(emptyMsg)}</p>`;
    return `<div class="bs-cards">${rows.map((r) => card(r, kind)).join('')}</div>`;
  }

  function section(title, hint, rows, kind, emptyMsg) {
    return `<section class="bs-section"><h2>${esc(title)} <span class="count">${rows.length}</span></h2>`
      + `<p class="hint">${esc(hint)}</p>${(view === 'charts' ? cards : table)(rows, kind, emptyMsg)}</section>`;
  }



  function render(data) {
    const el = root();
    if (!data.ready || !data.asof) {
      el.innerHTML = '<p class="bs-empty">עוד אין סריקת בסיסים. הסריקה רצה בכל שבת בערב והתוצאות יופיעו כאן אחריה.</p>';
      return;
    }
    currentRows = data.rows;
    lastData = data;
    const by = (b) => data.rows.filter((r) => r.bucket === b);
    const near = by('near'); const partial = by('partial'); const broke = by('breakout');
    const cov = data.coverage;

    const picker = data.dates.length > 1
      ? `<label>סריקה מתאריך <select id="bases-date">${data.dates
        .map((d) => `<option value="${esc(d)}"${d === data.asof ? ' selected' : ''}>${esc(shortDate(d))}</option>`).join('')}</select></label>`
      : '';
    const summary = data.summary.length
      ? `<ul class="bs-summary">${data.summary.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '';
    const counts = cov ? `נסרקו ${ltr(`${cov.fetched}/${cov.scanned}`)} מניות, ב-${num(cov.base_near, 0)} מהן יש בסיס תקף קרוב לפריצה. ` : '';

    el.innerHTML = `<p class="hint">סריקה שבועית מ-${ltr(shortDate(data.asof))}, מתעדכנת בכל שבת בערב. ${counts}</p>`
      + summary
      + `<div class="tools"><div class="bs-views" role="group" aria-label="תצוגה">${viewButton('charts', 'גרפים')}${viewButton('table', 'טבלה')}</div>${picker}</div>`
      + (view === 'charts' ? legend(false) : '')
      + section('קרובות לפריצה', 'בסיס ארוך מתחת לתקרה שטוחה. עברו את כל התנאים.',
        near, 'near', 'אין כרגע בסיסים קרובים לפריצה שעברו את כל התנאים.')
      + section('נכשלו בתנאי אחד', 'בסיס תקף וקרוב לפריצה. התנאי שנכשל מופיע ליד כל מניה.',
        partial, 'partial', 'אין מניות שנכשלו בתנאי אחד בלבד.')
      + section('פרצו לאחרונה', 'פרצו את התקרה בשבוע או בשבועיים האחרונים. לבדוק את נפח הפריצה לפני כניסה.',
        broke, 'breakout', 'אין מניות שפרצו לאחרונה.')
      + '<p class="hint">זו סריקה טכנית, לא ייעוץ השקעות.</p>';

    el.querySelectorAll('[data-view]').forEach((b) => {
      b.addEventListener('click', () => {
        view = b.dataset.view;
        render(lastData);
        el.querySelector(`[data-view="${view}"]`).focus(); // the buttons were redrawn
      });
    });
    el.querySelectorAll('canvas[data-chart]').forEach((cv) => {
      const r = currentRows.find((x) => x.ticker === cv.dataset.chart);
      if (r) mountChart(cv, r, seriesByTicker[r.ticker]);
    });

    el.querySelectorAll('.bs-row').forEach((tr) => {
      tr.addEventListener('click', () => openDetail(tr.dataset.tk, tr));
      tr.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDetail(tr.dataset.tk, tr); }
      });
    });
    const sel = document.getElementById('bases-date');
    if (sel) sel.addEventListener('change', () => fetchBases(sel.value));
  }

  function viewButton(id, label) {
    return `<button type="button" class="bs-view" data-view="${id}" aria-pressed="${view === id}">${label}</button>`;
  }

  async function fetchAllSeries(date) {
    if (!date) return {};
    try {
      const resp = await fetch(`/api/base-scan-series?date=${encodeURIComponent(date)}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return (await resp.json()).series || {};
    } catch (e) {
      console.error('base-scan series load failed', e);
      return null; // the tables still work; each card says the load failed
    }
  }

  let latestRequest = 0;

  async function fetchBases(date) {
    latestRequest += 1;
    const request = latestRequest;
    const el = root();
    el.setAttribute('aria-busy', 'true');
    try {
      const url = date ? `/api/base-scan?date=${encodeURIComponent(date)}` : '/api/base-scan';
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const series = await fetchAllSeries(data.asof);
      await window.subSectorsReady;
      if (request !== latestRequest) return; // a newer date was chosen meanwhile
      currentDate = data.asof;
      seriesFailed = series === null;
      seriesByTicker = series || {};
      render(data);
      loaded = true;
    } catch (e) {
      console.error('base-scan load failed', e);
      if (request !== latestRequest) return;
      loaded = false;
      el.innerHTML = '<p class="bs-empty">טעינת סריקת הבסיסים נכשלה. נסה לרענן.</p>';
    } finally {
      if (request === latestRequest) el.removeAttribute('aria-busy');
    }
  }

  /** Weekly candles with the breakout level and the stop. `readout` marks the big chart. */
  function mountChart(canvas, r, ser, readout) {
    window.mountCandles(canvas, ser, {
      averages: [...(readout ? [{ data: ser.m10 || [], color: MA10 }] : []), { data: ser.m30 || [], color: MA30 }],
      levels: [
        { value: r.buy_pivot ?? r.pivot, color: '#ffd166', label: 'רמת הפריצה', dash: [6, 4] },
        { value: r.stop, color: '#f87171', label: 'סטופ', dash: [2, 3], below: true },
      ],
      volume: !!readout,
      readout,
    });
  }

  function closeDetail() {
    const m = document.getElementById('bs-modal');
    if (!m) return;
    m.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onDetailKey);
    if (opener && document.contains(opener)) opener.focus();
    opener = null;
  }

  function onDetailKey(ev) {
    if (ev.key === 'Escape') { closeDetail(); return; }
    if (ev.key !== 'Tab') return;
    // The page behind is covered: Tab goes round inside the dialog.
    const items = [...document.querySelectorAll('#bs-modal button, #bs-modal a, #bs-modal canvas[tabindex]')];
    const at = items.indexOf(document.activeElement) + (ev.shiftKey ? -1 : 1);
    ev.preventDefault();
    items[(at + items.length) % items.length].focus();
  }

  function line(label, value, cls) {
    return `<div class="bs-kv"><span>${esc(label)}</span><b class="${cls || ''}">${value}</b></div>`;
  }

  function detailFacts(r, ser) {
    const tvSymbol = encodeURIComponent(String(r.ticker).replace(/\./g, '-'));
    const adv = ser && ser.adv50 != null ? num(ser.adv50, 0) : '—';
    const rs = ser && ser.rs_10w_pct != null ? pct(ser.rs_10w_pct, true) : '—';
    const fl = flags(r);
    return '<div class="bs-kvs">'
      + line('מחיר', ltr(num(r.close)))
      + line('רמת הפריצה', ltr(num(r.buy_pivot ?? r.pivot)))
      + line('מרחק מרמת הפריצה', ltr(pct(r.dist_pct, true)), distClass(r.dist_pct))
      + line('סטופ', stopCell(r), r.stop_wide ? 'bs-warn' : '')
      + line('אורך הבסיס', `${num(r.base_weeks, 0)} שבועות`)
      + line('עומק', ltr(pct(r.base_depth_pct, false)))
      + line('נגיעות בתקרה', num(r.touches, 0))
      + line('שלב המגמה', stageCell(r.stage))
      + line('התכווצות תנודתיות', yesNo(r.tight))
      + line('ייבוש נפח', yesNo(r.dryup))
      + line('חוזק מול השוק, 10 שבועות', ltr(rs))
      + line('ממוצעים 10/30/50/150/200', ser ? (ser.mas_ok ? 'מתכנסים או שטוחים' : 'לא מתכנסים') : '—')
      + line('ממוצע 30 שבועות', ser ? (ser.ma30w_ok ? 'שטוח או עולה' : 'יורד') : '—')
      + line('נפח ממוצע 50 יום', `${ltr(adv)}${r.low_liquidity ? ' (נמוך)' : ''}`, r.low_liquidity ? 'bs-warn' : '')
      + line('נפח הפריצה', r.breakout_vol_ratio == null ? '—' : ltr('×' + Number(r.breakout_vol_ratio).toFixed(1)))
      + '</div>'
      + uptrendTag(r)
      + (fl.length ? `<p class="bs-warn">${esc(fl.join(' · '))}</p>` : '')
      + (r.filters_failed ? `<p class="bs-warn">התנאי שנכשל: ${esc(r.filters_failed)}</p>` : '')
      + `<a class="dd-tv-link" href="https://www.tradingview.com/chart/?symbol=${tvSymbol}" target="_blank" rel="noopener noreferrer">פתח בטריידינג-וויו</a>`;
  }

  function noChart(modal, text) {
    const box = modal.querySelector('.bs-chart-box');
    if (box) box.innerHTML = `<p class="bs-empty">${esc(text)}</p>`;
  }

  async function openDetail(ticker, from) {
    const r = currentRows.find((x) => x.ticker === ticker);
    if (!r) return;
    closeDetail();
    opener = from || null;
    const m = document.createElement('div');
    m.id = 'bs-modal';
    m.className = 'bs-modal-overlay';
    m.innerHTML = '<div class="bs-modal" role="dialog" aria-modal="true" aria-labelledby="bs-modal-title">'
      + `<header class="dd-head"><div><h2 class="dd-ticker" id="bs-modal-title">${ltr(r.ticker)}</h2>`
      + `<p class="dd-sub">${esc([r.sector, window.subSectorOf(r.ticker)].filter(Boolean).join(' · '))}</p></div>`
      + '<button type="button" class="btn-close" aria-label="סגירה"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></header>'
      + `<div class="bs-modal-body"><div><div class="bs-chart-box"><canvas class="bs-canvas" role="img" aria-label="גרף שבועי של ${esc(r.ticker)}. חצים ימינה ושמאלה עוברים בין השבועות"></canvas>`
      + `<p class="chart-readout" role="status"></p>${legend(true)}</div></div>`
      + '<div id="bs-facts"></div></div></div>';
    document.body.appendChild(m);
    document.body.style.overflow = 'hidden';
    m.addEventListener('click', (ev) => { if (ev.target === m) closeDetail(); });
    m.querySelector('.btn-close').addEventListener('click', closeDetail);
    m.querySelector('.btn-close').focus();
    document.addEventListener('keydown', onDetailKey);
    const facts = m.querySelector('#bs-facts');
    facts.innerHTML = detailFacts(r, null);
    try {
      const url = `/api/base-scan-series?date=${encodeURIComponent(currentDate)}&ticker=${encodeURIComponent(ticker)}`;
      const resp = await fetch(url);
      if (resp.status === 404) { noChart(m, `${NO_DATA} הגרף יופיע בסריקה הבאה.`); return; }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const ser = await resp.json();
      if (!document.getElementById('bs-modal')) return; // closed while loading
      facts.innerHTML = detailFacts(r, ser);
      mountChart(m.querySelector('canvas'), r, ser, m.querySelector('.chart-readout'));
    } catch (e) {
      console.error('base-scan series load failed', e);
      noChart(m, LOAD_FAILED);
    }
  }

  /* upTo = the date chosen at the top of the page. The picker inside the tab still overrides it
   * until the top date changes. */
  let followed;
  window.loadBases = function loadBases(upTo) {
    if (loaded && upTo === followed) return;
    followed = upTo;
    fetchBases(upTo);
  };
})();
