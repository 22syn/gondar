/* "בסיסים" tab — weekly base-before-breakout scan (Weinstein / Minervini / O'Neil).
 * Data: /api/base-scan, written once a week (Saturday 20:00 Israel) from
 * scripts/base-scan. A separate method from the daily signals grid: own API,
 * own tables, own tables on screen. Exposes window.loadBases(), called on tab open. */
(function () {
  'use strict';

  const root = () => document.getElementById('bases-root');
  let loaded = false;
  let currentDate = null;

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
      const strong = bv != null && Number(bv) >= 1.5;
      const cell = bv == null ? '—'
        : `${ltr('x' + Number(bv).toFixed(1))} ${strong ? 'נפח גבוה' : 'נפח חלש, חשד לפריצת שווא'}`;
      return `<td class="${strong ? 'bs-up' : 'bs-warn'}">${cell}</td><td class="bs-notes">${notes}</td>`;
    }
    return `<td class="bs-notes">${notes}</td>`;
  }

  function row(r, kind) {
    return '<tr>'
      + `<td class="bs-score">${num(r.score, 0)}</td>`
      + `<td class="bs-tk">${ltr(r.ticker)}</td>`
      + `<td class="bs-left">${esc(r.sector || '—')}</td>`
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
      + `<td>${ltr(num(r.buy_pivot))}</td>`
      + `<td>${stopCell(r)}</td>`
      + lastCols(r, kind)
      + '</tr>';
  }

  const HEAD = ['ציון', 'מניה', 'סקטור', 'מחיר', 'פיבוט', 'מרחק', 'אורך (שבועות)', 'עומק', 'שלב',
    'כיווץ', 'מחזור יבש', 'כוח יחסי', 'מחזור יחסי', 'קנייה', 'סטופ (מהפיבוט)'];

  function table(rows, kind, emptyMsg) {
    if (!rows.length) return `<p class="bs-empty">${esc(emptyMsg)}</p>`;
    const extra = kind === 'partial' ? ['פילטר שנכשל', 'הערות']
      : kind === 'breakout' ? ['נפח הפריצה', 'הערות'] : ['הערות'];
    const head = [...HEAD, ...extra].map((h) => `<th scope="col">${esc(h)}</th>`).join('');
    return '<div class="table-wrap bs-wrap"><table class="bs-table">'
      + `<thead><tr>${head}</tr></thead><tbody>${rows.map((r) => row(r, kind)).join('')}</tbody></table></div>`;
  }

  function section(title, hint, rows, kind, emptyMsg) {
    return `<section class="bs-section"><h2 class="bs-h2">${esc(title)} <span class="bs-count">${rows.length}</span></h2>`
      + `<p class="bs-hint">${esc(hint)}</p>${table(rows, kind, emptyMsg)}</section>`;
  }

  function chip(label, value) {
    return `<div class="bs-chip">${esc(label)} <b>${esc(value)}</b></div>`;
  }

  function render(data) {
    const el = root();
    if (!data.ready || !data.asof) {
      el.innerHTML = '<div class="bs-empty-state"><span class="material-symbols-outlined" aria-hidden="true">schedule</span>'
        + '<p>עוד אין סריקת בסיסים. הסריקה רצה בשבת ב-20:00 (שעון ישראל) והתוצאות יופיעו כאן אחריה.</p></div>';
      return;
    }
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
      + `<p class="bs-sub">נתוני נרות שבועיים · נכון ל-${ltr(data.asof)} · מתעדכן בשבת ב-20:00</p></div>${picker}</div>`
      + summary
      + `<div class="bs-chips">${chips}</div>`
      + section('קרובות לפריצה', 'בסיס ארוך מתחת לתקרה שטוחה, עברו את כל פילטרי ההכנה לפריצה.',
        near, 'near', 'אין בסיסים קרובים לפריצה שעברו את כל הפילטרים.')
      + section('נכשלו בפילטר אחד בלבד', 'בסיס תקף וקרוב לפיבוט. נכשלו בפילטר אחד, שמוצג בטבלה.',
        partial, 'partial', 'אין מניות שנכשלו בפילטר אחד בלבד.')
      + section('פריצות טריות', 'פרצו את התקרה בשבוע או בשבועיים האחרונים. בדוק נפח פריצה לפני כניסה.',
        broke, 'breakout', 'אין ניירות שפרצו את התקרה לאחרונה.')
      + '<p class="bs-foot">הדוח המלא עם גרפים שבועיים נשלח ב-PDF לטלגרם בכל שבת. זו סריקה טכנית, לא ייעוץ השקעות.</p>';

    const sel = document.getElementById('bases-date');
    if (sel) sel.addEventListener('change', () => fetchBases(sel.value));
  }

  async function fetchBases(date) {
    const el = root();
    el.setAttribute('aria-busy', 'true');
    try {
      const url = date ? `/api/base-scan?date=${encodeURIComponent(date)}` : '/api/base-scan';
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      currentDate = data.asof;
      render(data);
      loaded = true;
    } catch (e) {
      console.error('base-scan load failed', e);
      el.innerHTML = '<p class="bs-empty">טעינת סריקת הבסיסים נכשלה. נסה לרענן.</p>';
    } finally {
      el.removeAttribute('aria-busy');
    }
  }

  window.loadBases = function loadBases() {
    if (!loaded) fetchBases(currentDate);
  };
})();
