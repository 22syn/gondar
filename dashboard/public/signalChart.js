/* Daily candle chart for the signals side panel: candles, volume, SMA 21/50/150.
 * Exposes window.mountSignalChart(box, ticker, asOf). */
(function () {
  'use strict';

  const SHOWN = 130; // about six months of sessions
  const AVERAGES = [[21, '#2ad4c0'], [50, '#ffa940'], [150, '#b48cff']];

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
      avg: AVERAGES.map(([n, color]) => ({ n, color, data: cut(sma(ser.c, n)) })),
    };
  }

  function draw(canvas, w) {
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);

    const right = 48;
    const plotW = W - right;
    const priceH = H * 0.74;
    const volBottom = H - 14;
    const averages = w.avg.flatMap((a) => a.data.filter((v) => v != null));
    const min = Math.min(...w.l, ...averages);
    const max = Math.max(...w.h, ...averages);
    const y = (v) => 6 + (priceH - 10) * (1 - (v - min) / (max - min || 1));
    const step = plotW / w.d.length;
    const x = (i) => step * (i + 0.5);
    const maxVol = Math.max(...w.v, 1);
    const bw = Math.max(1, step * 0.65);

    w.c.forEach((c, i) => {
      const color = c >= w.o[i] ? '#2ecc71' : '#ff5c6c';
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x(i), y(w.h[i]));
      g.lineTo(x(i), y(w.l[i]));
      g.stroke();
      g.fillRect(x(i) - bw / 2, Math.min(y(w.o[i]), y(c)), bw, Math.max(1, Math.abs(y(w.o[i]) - y(c))));
      const vh = (volBottom - priceH - 4) * (w.v[i] / maxVol);
      g.globalAlpha = 0.55;
      g.fillRect(x(i) - bw / 2, volBottom - vh, bw, vh);
      g.globalAlpha = 1;
    });

    w.avg.forEach(({ color, data }) => {
      g.strokeStyle = color;
      g.lineWidth = 1.3;
      g.beginPath();
      let started = false;
      data.forEach((v, i) => {
        if (v == null) return;
        if (started) g.lineTo(x(i), y(v)); else g.moveTo(x(i), y(v));
        started = true;
      });
      g.stroke();
    });

    g.fillStyle = '#93a7c6';
    g.font = '11px sans-serif';
    g.direction = 'ltr';
    g.textAlign = 'left';
    [max, (max + min) / 2, min].forEach((v) => g.fillText(v.toFixed(v >= 1000 ? 0 : 2), plotW + 4, y(v) + 4));
    g.fillText(w.d[0], 0, H - 2);
    g.textAlign = 'right';
    g.fillText(w.d[w.d.length - 1], plotW, H - 2);
  }

  function message(box, text) {
    box.textContent = text;
    box.classList.add('dd-chart--empty');
  }

  window.mountSignalChart = async function mountSignalChart(box, ticker, asOf) {
    if (!box) return;
    message(box, 'טוען גרף…');
    let ser;
    try {
      const resp = await fetch(`/api/signal-series?ticker=${encodeURIComponent(ticker)}`);
      if (resp.status === 404) { message(box, 'אין עדיין נתוני גרף למנייה הזו. הגרף יופיע אחרי הסריקה הבאה שבה תעלה.'); return; }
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
    box.innerHTML = '<div class="dd-chart-canvas" dir="ltr"><canvas role="img" aria-label="גרף נרות יומי"></canvas></div>'
      + '<p class="dd-chart-legend">'
      + AVERAGES.map(([n, color]) => `<span><i style="background:${color}"></i>ממוצע ${n}</span>`).join('')
      + '<span>למטה: נפח יומי</span></p>';
    const canvas = box.querySelector('canvas');
    new ResizeObserver(() => draw(canvas, w)).observe(canvas);
  };
})();
