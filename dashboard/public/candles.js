/* Candle chart shared by the signals panel and the bases tab: price scale, dates, volume,
 * averages, labelled levels and a pointer readout. Canvas only, no library.
 * Exposes window.mountCandles(canvas, series, options). */
(function () {
  'use strict';

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const FONT = '12px "IBM Plex Sans Hebrew", system-ui, sans-serif';
  const SCALE_W = 52;
  const DATES_H = 20;

  /** Round price steps (1, 2 or 5 times a power of ten) that give three or four grid lines. */
  function ticks(min, max) {
    const raw = (max - min) / 3 || 1;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw);
    const out = [];
    for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v);
    return { values: out, digits: Math.max(0, -Math.floor(Math.log10(step))) };
  }

  /** 2026-12-28 → 28.12, with the year on the two ends. */
  function shortDate(iso, withYear) {
    const [y, m, d] = iso.split('-');
    return withYear ? `${d}.${m}.${y.slice(2)}` : `${d}.${m}`;
  }

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{d: string[], o?: number[], h?: number[], l?: number[], c: number[], v?: number[]}} ser
   * @param {{averages: Array<{data: number[], color: string}>, volume?: boolean,
   *   levels: Array<{value: number, color: string, label: string, dash: number[], below?: boolean}>}} opt
   */
  function draw(canvas, ser, opt) {
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return null;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.font = FONT;
    g.direction = 'ltr';

    const n = ser.d.length;
    const plotW = W - SCALE_W;
    const bottom = H - DATES_H;
    const priceH = opt.volume && ser.v ? bottom * 0.8 : bottom;
    const levels = opt.levels.filter((l) => l.value != null && Number(l.value) > 0);
    const known = (list) => list.filter((v) => v != null && Number(v) > 0).map(Number);
    const all = known([...(ser.l || ser.c), ...(ser.h || ser.c), ...levels.map((l) => l.value),
      ...opt.averages.flatMap((a) => a.data)]);
    if (!all.length) return null;
    const min = Math.min(...all);
    const max = Math.max(...all);
    const y = (v) => 10 + (priceH - 20) * (1 - (v - min) / (max - min || 1));
    const step = plotW / n;
    const x = (i) => step * (i + 0.5);
    const up = css('--up');
    const down = css('--down');
    const muted = css('--muted');

    const scale = ticks(min, max);
    g.strokeStyle = css('--border');
    g.lineWidth = 1;
    g.textAlign = 'left';
    for (const v of scale.values) {
      g.beginPath(); g.moveTo(0, y(v)); g.lineTo(plotW, y(v)); g.stroke();
      g.fillStyle = muted;
      g.fillText(v.toFixed(scale.digits), plotW + 6, y(v) + 4);
    }

    if (ser.o) {
      const bw = Math.max(1, step * 0.66);
      const maxVol = opt.volume && ser.v ? Math.max(...ser.v.map((v) => Number(v) || 0), 1) : 0;
      for (let i = 0; i < n; i += 1) {
        const [o, h, l, c] = [ser.o[i], ser.h[i], ser.l[i], ser.c[i]];
        if (o == null || h == null || l == null || c == null) continue;
        g.strokeStyle = g.fillStyle = c >= o ? up : down;
        g.beginPath(); g.moveTo(x(i), y(h)); g.lineTo(x(i), y(l)); g.stroke();
        g.fillRect(x(i) - bw / 2, Math.min(y(o), y(c)), bw, Math.max(1, Math.abs(y(o) - y(c))));
        if (maxVol) {
          const vh = (bottom - priceH - 4) * ((ser.v[i] || 0) / maxVol);
          g.globalAlpha = 0.45;
          g.fillRect(x(i) - bw / 2, bottom - vh, bw, vh);
          g.globalAlpha = 1;
        }
      }
    }

    const path = (data, color) => {
      g.strokeStyle = color;
      g.lineWidth = 1.6;
      g.beginPath();
      let started = false;
      data.forEach((v, i) => {
        if (v == null) return;
        if (started) g.lineTo(x(i), y(v)); else g.moveTo(x(i), y(v));
        started = true;
      });
      g.stroke();
    };
    if (!ser.o) path(ser.c, css('--text')); // older scans have closes only
    opt.averages.forEach((a) => path(a.data, a.color));

    for (const l of levels) {
      g.strokeStyle = l.color;
      g.lineWidth = 1.4;
      g.setLineDash(l.dash);
      g.beginPath(); g.moveTo(0, y(l.value)); g.lineTo(plotW, y(l.value)); g.stroke();
      g.setLineDash([]);
      // Price first in a left-to-right run, so the number never flips inside the Hebrew label.
      const text = `\u200E${Number(l.value).toFixed(2)} \u200F${l.label}`;
      const at = y(l.value) + (l.below || y(l.value) < 24 ? 15 : -6);
      g.lineWidth = 4;
      g.strokeStyle = css('--surface');
      g.strokeText(text, 2, at);
      g.fillStyle = l.color;
      g.fillText(text, 2, at);
    }

    g.fillStyle = muted;
    const marks = Math.min(n, plotW < 300 ? 3 : 4);
    for (let j = 0; j < marks; j += 1) {
      const i = marks === 1 ? 0 : Math.round(((n - 1) * j) / (marks - 1));
      const end = j === 0 || j === marks - 1;
      g.textAlign = j === 0 ? 'left' : j === marks - 1 ? 'right' : 'center';
      g.fillText(shortDate(ser.d[i], end), j === 0 ? 0 : j === marks - 1 ? plotW : x(i), H - 4);
    }
    return { step, n };
  }

  /** Draw now and on every resize. With `readout`, a pointer or the arrow keys walk the bars. */
  window.mountCandles = function mountCandles(canvas, ser, opt) {
    let geo = null;
    new ResizeObserver(() => { geo = draw(canvas, ser, opt); }).observe(canvas);
    const out = opt.readout;
    if (!out || !ser.d.length) return;

    const price = (v) => (v == null ? '—' : `<bdi dir="ltr">${Number(v).toFixed(2)}</bdi>`);
    let at = ser.d.length - 1;
    const say = (i) => {
      at = Math.max(0, Math.min(ser.d.length - 1, i));
      const range = ser.h ? ` · גבוה ${price(ser.h[at])} · נמוך ${price(ser.l[at])}` : '';
      out.innerHTML = `<bdi dir="ltr">${shortDate(ser.d[at], true)}</bdi> · סגירה ${price(ser.c[at])}${range}`;
    };
    say(at);
    canvas.tabIndex = 0;
    canvas.addEventListener('pointermove', (e) => {
      if (geo) say(Math.floor((e.clientX - canvas.getBoundingClientRect().left) / geo.step));
    });
    canvas.addEventListener('pointerleave', () => say(ser.d.length - 1));
    canvas.addEventListener('keydown', (e) => {
      // The chart runs left to right even though the page does not.
      const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (move) { e.preventDefault(); say(at + move); }
    });
  };
})();
