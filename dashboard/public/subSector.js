/* Sub-sector labels (ticker → string), shared by the signals and bases screens.
 * Display only: a failed load leaves the map empty and every screen shows the sector alone. */
(() => {
  let map = new Map();
  window.subSectorOf = (ticker) => map.get(String(ticker || '').toUpperCase()) || '';
  window.subSectorsReady = fetch('/api/subsectors')
    .then((r) => (r.ok ? r.json() : {}))
    .then((o) => { map = new Map(Object.entries(o)); })
    .catch((e) => console.warn('sub-sector load failed', e));
})();
