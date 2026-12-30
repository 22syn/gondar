/* Daily candle chart for the signals side panel, drawn by candles.js.
 * Exposes window.mountSignalChart(box, ticker, asOf, distPivot). */
(function () {
  'use strict';

  const SHOWN = 130; // about six months of sessions
  const AVERAGES = [[21, '#2ad4c0'], [50, '#ff6b35'], [150, '#b48cff']];

  function sma(values, n) {
    let sum = 0;
    return values.map((v, i) => {
      sum += v;
      if (i >= n) sum -= values[i - n];
      return i >= n - 1 ? sum / n : null;
    });
  }

  /* Averages run over the whole series, then both are cut to the window ending at asOf. */
  function view(ser, asOf) {
    let end = ser.d.length;
    while (asOf && end > 0 && ser.d[end - 1] > asOf) end -= 1;
    const from = Math.max(0, end - SHOWN);
    const cut = (a) => a.slice(from, end);
    return {
      d: cut(ser.d), o: cut(ser.o), h: cut(ser.h), l: cut(ser.l), c: cut(ser.c), v: cut(ser.v),
      averages: AVERAGES.map(([n, color]) => ({ color, data: cut(sma(ser.c, n)) })),
    };
  }

  function message(box, text) {
    box.textContent = text;
    box.classList.add('dd-chart--empty');
  }

  window.mountSignalChart = async function mountSignalChart(box, ticker, asOf, distPivot) {
    if (!box) return;
    message(box, 'טוען גרף…');
    let ser;
    try {
      const resp = await fetch(`/api/signal-series?ticker=${encodeURIComponent(ticker)}`);
      if (resp.status === 404) { message(box, 'אין עדיין נתוני גרף למניה הזו. הגרף יופיע אחרי הסריקה הבאה שבה תעלה.'); return; }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      ser = await resp.json();
    } catch (e) {
      console.error('signal series load failed', e);
      message(box, 'טעינת הגרף נכשלה.');
      return;
    }
    if (!box.isConnected) return; // the panel was re-rendered while loading
    const w = view(ser, asOf);
    if (!w.d.length) { message(box, 'אין נתוני גרף עד לתאריך הזה.'); return; }
    box.classList.remove('dd-chart--empty');
    box.innerHTML = '<canvas class="dd-chart-canvas" role="img" aria-label="גרף נרות יומי. חצים ימינה ושמאלה עוברים בין הימים"></canvas>'
      + '<p class="chart-readout" role="status"></p><p class="chart-legend">'
      + AVERAGES.map(([n, color]) => `<span><i style="background:${color}"></i>ממוצע ${n} יום</span>`).join('')
      + '<span>עמודות למטה: נפח</span></p>';
    // distPivot = percent still below the breakout level, measured on that day's close.
    // Only a day that is itself in the series can place the line.
    const last = w.d.length - 1;
    const pivot = distPivot > 0 && w.d[last] === asOf ? w.c[last] / (1 - distPivot / 100) : null;
    window.mountCandles(box.querySelector('canvas'), w, {
      averages: w.averages,
      levels: [{ value: pivot, color: '#ffd166', label: 'רמת הפריצה', dash: [6, 4] }],
      volume: true,
      readout: box.querySelector('.chart-readout'),
    });
  };
})();
