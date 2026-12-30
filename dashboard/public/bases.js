/* "בסיסים" tab — weekly base-before-breakout scan (Weinstein / Minervini / O'Neil).
 * Data: /api/base-scan, written once a week (Saturday evening) from
 * scripts/base-scan. A separate method from the daily signals grid: own API,
 * own tables, own tables on screen. Exposes window.loadBases(), called on tab open. */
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
  const LEGEND = '<p class="bs-legend"><span class="bs-key bs-key--pivot">תקרה (פיבוט)</span>'
    + '<span class="bs-key bs-key--stop">סטופ</span><span class="bs-key bs-key--ma30">ממוצע 30 שבועות</span>'
    + '<span>למטה: נפח שבועי</span></p>';

  function ltr(text) { return `<span dir="ltr">${esc(text)}</span>`; }

  function distClass(v) {
    if (v == null) return '';
    return Number(v) >= 0 ? 'bs-up' : 'bs-dim';
  }

  function stageCell(stage) {
    const good = stage === '2A' || stage === '2';
    return `<span class="bs-stage${good ? ' bs-stage--ok' : ''}">${esc(stage ?? '—')}</span>`;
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
    const notes = esc(r.notes || (flags(r).join(' | ')) || '—');
    if (kind === 'partial') {
      return `<td class="bs-warn">${esc(r.filters_failed || '—')}</td><td class="bs-notes">${notes}</td>`;
    }
    if (kind === 'breakout') {
      const bv = r.breakout_vol_ratio;
      const strong = bv != null && Number(bv) >= BREAKOUT_VOL_MIN;
      const cell = bv == null ? '—'
        : `${ltr('x' + Number(bv).toFixed(1))} ${strong ? 'נפח גבוה' : 'נפח חלש, חשד לפריצת שווא'}`;
      return `<td class="${strong ? 'bs-up' : 'bs-warn'}">${cell}</td><td class="bs-notes">${notes}</td>`;
    }
    return `<td class="bs-notes">${notes}</td>`;
  }

  function row(r, kind) {
    return `<tr class="bs-row" tabindex="0" data-tk="${esc(r.ticker)}" title="לחץ לגרף ופרטים">`
      + `<td class="bs-score">${num(r.score, 0)}</td>`
      + `<td class="bs-tk">${ltr(r.ticker)}${nameLine(r.ticker)}</td>`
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
      + `<td>${ltr(r.rvol == null ? '—' : 'x' + Number(r.rvol).toFixed(1))}</td>`
      + `<td>${ltr(num(seriesByTicker[r.ticker]?.adv50, 0))}</td>`
      + `<td>${ltr(num(r.buy_pivot))}</td>`
      + `<td>${stopCell(r)}</td>`
      + lastCols(r, kind)
      + '</tr>';
  }

  const HEAD = ['ציון', 'מניה', 'סקטור', 'מחיר', 'פיבוט', 'מרחק', 'אורך (שבועות)', 'עומק', 'שלב',
    'כיווץ', 'מחזור יבש', 'כוח יחסי', 'מחזור יחסי', 'נפח 50 יום', 'קנייה', 'סטופ (מהפיבוט)'];

  function table(rows, kind, emptyMsg) {
    if (!rows.length) return `<p class="bs-empty">${esc(emptyMsg)}</p>`;
    const extra = kind === 'partial' ? ['פילטר שנכשל', 'הערות']
      : kind === 'breakout' ? ['נפח הפריצה', 'הערות'] : ['הערות'];
    const head = [...HEAD, ...extra].map((h) => `<th scope="col">${esc(h)}</th>`).join('');
    return '<div class="table-wrap bs-wrap"><table class="bs-table">'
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
      `מרחק ${ltr(pct(r.dist_pct, true))}`,
      `שלב ${stageCell(r.stage)}`,
      `${num(r.base_weeks, 0)} שבועות`,
      `עומק ${ltr(pct(r.base_depth_pct, false))}`,
      `סטופ ${stopCell(r)}`,
      kind === 'breakout' && bv != null ? `נפח פריצה ${ltr('x' + Number(bv).toFixed(1))}` : '',
      `נפח 50 יום ${ltr(num(seriesByTicker[r.ticker]?.adv50, 0))}`,
    ].filter(Boolean).map((f) => `<span>${f}</span>`).join('');
    const body = seriesByTicker[r.ticker]
      ? `<canvas class="bs-mini" data-chart="${esc(r.ticker)}" role="img" aria-label="גרף שבועי ${esc(r.ticker)}"></canvas>`
      : `<p class="bs-empty">${seriesFailed ? LOAD_FAILED : NO_DATA}</p>`;
    return `<article class="bs-card bs-row" tabindex="0" data-tk="${esc(r.ticker)}" title="לחץ להגדלה ופרטים">`
      + `<div class="bs-card-head"><div><b class="bs-tk">${ltr(r.ticker)}</b>${nameLine(r.ticker)}</div>`
      + `<span class="bs-score">${num(r.score, 0)}</span></div>`
      + `<div class="bs-facts-line">${facts}</div>${uptrendTag(r)}${body}`
      + (warn.length ? `<p class="bs-warn bs-flags">${esc(warn.join(' | '))}</p>` : '')
      + '</article>';
  }

  function cards(rows, kind, emptyMsg) {
    if (!rows.length) return `<p class="bs-empty">${esc(emptyMsg)}</p>`;
    return `<div class="bs-cards">${rows.map((r) => card(r, kind)).join('')}</div>`;
  }

  function section(title, hint, rows, kind, emptyMsg) {
    return `<section class="bs-section"><h2 class="bs-h2">${esc(title)} <span class="bs-count">${rows.length}</span></h2>`
      + `<p class="bs-hint">${esc(hint)}</p>${(view === 'charts' ? cards : table)(rows, kind, emptyMsg)}</section>`;
  }

  function chip(label, value) {
    return `<div class="bs-chip">${esc(label)} <b>${esc(value)}</b></div>`;
  }

  function render(data) {
    const el = root();
    if (!data.ready || !data.asof) {
      el.innerHTML = '<div class="bs-empty-state"><span class="material-symbols-outlined" aria-hidden="true">schedule</span>'
        + '<p>עוד אין סריקת בסיסים. הסריקה רצה בכל שבת בערב והתוצאות יופיעו כאן אחריה.</p></div>';
      return;
    }
    currentRows = data.rows;
    lastData = data;
    const by = (b) => data.rows.filter((r) => r.bucket === b);
    const near = by('near'); const partial = by('partial'); const broke = by('breakout');
    const cov = data.coverage;

    const picker = data.dates.length > 1
      ? `<label class="bs-picker">סריקה מתאריך <select id="bases-date">${data.dates
        .map((d) => `<option value="${esc(d)}"${d === data.asof ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>`
      : '';
    const summary = data.summary.length
      ? `<ul class="bs-summary">${data.summary.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '';
    const chips = [
      cov ? chip('בסיס תקף וקרוב לפיבוט', cov.base_near) : '',
      chip('עברו את כל הפילטרים', near.length),
      chip('נכשלו בפילטר אחד', partial.length),
      chip('פריצות טריות', broke.length),
      cov ? chip('נסרקו', `${cov.fetched}/${cov.scanned}`) : '',
    ].join('');

    el.innerHTML = '<div class="bs-head"><div>'
      + '<h1 class="bs-h1">סריקת בסיסים לפני פריצה</h1>'
      + `<p class="bs-sub">נתוני נרות שבועיים · נכון ל-${ltr(data.asof)} · מתעדכן בכל שבת בערב</p></div>${picker}</div>`
      + summary
      + `<div class="bs-chips">${chips}</div>`
      + `<div class="bs-views" role="group" aria-label="תצוגה">${viewButton('charts', 'גרפים')}${viewButton('table', 'טבלה')}</div>`
      + (view === 'charts' ? LEGEND : '')
      + section('קרובות לפריצה', 'בסיס ארוך מתחת לתקרה שטוחה, עברו את כל פילטרי ההכנה לפריצה.',
        near, 'near', 'אין בסיסים קרובים לפריצה שעברו את כל הפילטרים.')
      + section('נכשלו בפילטר אחד בלבד', 'בסיס תקף וקרוב לפיבוט. הפילטר שנכשל מוצג ליד כל מניה.',
        partial, 'partial', 'אין מניות שנכשלו בפילטר אחד בלבד.')
      + section('פריצות טריות', 'פרצו את התקרה בשבוע או בשבועיים האחרונים. בדוק נפח פריצה לפני כניסה.',
        broke, 'breakout', 'אין ניירות שפרצו את התקרה לאחרונה.')
      + '<p class="bs-foot">זו סריקה טכנית, לא ייעוץ השקעות.</p>';

    el.querySelectorAll('[data-view]').forEach((b) => {
      b.addEventListener('click', () => { view = b.dataset.view; render(lastData); });
    });
    el.querySelectorAll('canvas[data-chart]').forEach((cv) => {
      const r = currentRows.find((x) => x.ticker === cv.dataset.chart);
      if (r) watchChart(cv, r, seriesByTicker[r.ticker], false);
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
      el.innerHTML = '<p class="bs-empty">טעינת סריקת הבסיסים נכשלה. נסה לרענן.</p>';
    } finally {
      el.removeAttribute('aria-busy');
    }
  }

  /* ── Weekly candle chart: candles, volume, SMA 10w/30w, pivot, stop ── */
  function cssVar(name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }

  function drawCandles(canvas, r, ser, big) {
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);

    const pivot = r.buy_pivot ?? r.pivot;
    const n = ser.d.length;
    const right = 52;
    const plotW = W - right;
    const priceH = H * (ser.v ? 0.76 : 0.96) - (big ? 14 : 0);
    const values = [...(ser.l || ser.c), ...(ser.h || ser.c), pivot, r.stop]
      .filter((v) => v != null && Number(v) > 0).map(Number);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const y = (v) => 6 + (priceH - 10) * (1 - (v - min) / (max - min || 1));
    const step = plotW / n;
    const x = (i) => step * (i + 0.5);
    const up = cssVar('--up', '#2ecc71');
    const down = '#ff5c6c';
    const muted = cssVar('--muted', '#93a7c6');

    const maxVol = ser.v ? Math.max(...ser.v.map((v) => Number(v) || 0), 1) : 0;
    const volBottom = H - (big ? 14 : 0);
    for (let i = 0; i < n; i += 1) {
      if (!ser.o) break;
      const o = ser.o[i];
      const c = ser.c[i];
      if (o == null || c == null || ser.h[i] == null || ser.l[i] == null) continue;
      const color = c >= o ? up : down;
      const bw = Math.max(1, step * 0.65);
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x(i), y(ser.h[i]));
      g.lineTo(x(i), y(ser.l[i]));
      g.stroke();
      g.fillRect(x(i) - bw / 2, Math.min(y(o), y(c)), bw, Math.max(1, Math.abs(y(o) - y(c))));
      const vh = (volBottom - priceH - 4) * ((ser.v[i] || 0) / maxVol);
      g.globalAlpha = 0.55;
      g.fillRect(x(i) - bw / 2, volBottom - vh, bw, vh);
      g.globalAlpha = 1;
    }

    function path(data, color, width) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      let started = false;
      data.forEach((v, i) => {
        if (v == null) return;
        if (started) g.lineTo(x(i), y(v)); else g.moveTo(x(i), y(v));
        started = true;
      });
      g.stroke();
    }
    if (!ser.o) path(ser.c, cssVar('--text', '#e8eef8'), 1.6); // older scans have closes only
    if (big) path(ser.m10, '#2ad4c0', 1);
    path(ser.m30, '#ffa940', 1.5);

    function level(v, color, dash) {
      if (v == null || !(Number(v) > 0)) return;
      g.setLineDash(dash);
      g.strokeStyle = color;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(0, y(v));
      g.lineTo(plotW, y(v));
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = color;
      g.font = '11px sans-serif';
      g.textAlign = 'left';
      g.direction = 'ltr';
      g.fillText(num(v), plotW + 4, y(v) + 4);
    }
    level(pivot, '#ffd166', [6, 4]);
    level(r.stop, down, [2, 3]);

    if (big) {
      g.fillStyle = muted;
      g.font = '11px sans-serif';
      g.direction = 'ltr';
      g.textAlign = 'left';
      g.fillText(ser.d[0], 0, H - 2);
      g.textAlign = 'right';
      g.fillText(ser.d[n - 1], plotW, H - 2);
    }
  }

  /* Draws once the canvas has a size, and again when the size changes. */
  function watchChart(canvas, r, ser, big) {
    new ResizeObserver(() => drawCandles(canvas, r, ser, big)).observe(canvas);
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

  function onDetailKey(ev) { if (ev.key === 'Escape') closeDetail(); }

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
      + line('פיבוט (נקודת קנייה)', ltr(num(r.buy_pivot ?? r.pivot)))
      + line('מרחק מהפיבוט', ltr(pct(r.dist_pct, true)), distClass(r.dist_pct))
      + line('סטופ', stopCell(r), r.stop_wide ? 'bs-warn' : '')
      + line('אורך הבסיס', `${num(r.base_weeks, 0)} שבועות`)
      + line('עומק', ltr(pct(r.base_depth_pct, false)))
      + line('נגיעות בתקרה', num(r.touches, 0))
      + line('שלב ויינשטיין', stageCell(r.stage))
      + line('כיווץ תנודתיות', yesNo(r.tight))
      + line('ייבוש נפח', yesNo(r.dryup))
      + line('חוזק יחסי 10 שבועות', ltr(rs))
      + line('ממוצעים 10/30/50/150/200', ser ? (ser.mas_ok ? 'מתכנסים או שטוחים' : 'לא מתכנסים') : '—')
      + line('ממוצע 30 שבועות', ser ? (ser.ma30w_ok ? 'שטוח או עולה' : 'יורד') : '—')
      + line('נפח ממוצע 50 יום', `${ltr(adv)}${r.low_liquidity ? ' (נמוך)' : ''}`, r.low_liquidity ? 'bs-warn' : '')
      + line('נפח פריצה', r.breakout_vol_ratio == null ? '—' : ltr('x' + Number(r.breakout_vol_ratio).toFixed(1)))
      + '</div>'
      + uptrendTag(r)
      + (fl.length ? `<p class="bs-warn bs-flags">${esc(fl.join(' | '))}</p>` : '')
      + (r.filters_failed ? `<p class="bs-warn bs-flags">פילטר שנכשל: ${esc(r.filters_failed)}</p>` : '')
      + `<a class="bs-tv" href="https://www.tradingview.com/chart/?symbol=${tvSymbol}" target="_blank" rel="noopener noreferrer">פתח ב-TradingView</a>`;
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
      + `<div class="bs-modal-head"><h2 id="bs-modal-title" class="bs-h2">${ltr(r.ticker)} <span class="bs-count">${esc([r.sector, window.subSectorOf(r.ticker)].filter(Boolean).join(' · '))}</span></h2>`
      + '<button type="button" class="bs-close" aria-label="סגור">✕</button></div>'
      + '<div class="bs-modal-body"><div><div class="bs-chart-box" dir="ltr"><canvas id="bs-chart" role="img" aria-label="גרף שבועי"></canvas></div>'
      + LEGEND + '</div>'
      + '<div id="bs-facts"></div></div></div>';
    document.body.appendChild(m);
    document.body.style.overflow = 'hidden';
    m.addEventListener('click', (ev) => { if (ev.target === m) closeDetail(); });
    m.querySelector('.bs-close').addEventListener('click', closeDetail);
    m.querySelector('.bs-close').focus();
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
      watchChart(m.querySelector('#bs-chart'), r, ser, true);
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
