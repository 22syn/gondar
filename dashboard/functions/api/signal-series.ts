// dashboard/functions/api/signal-series.ts
// Daily candles of one signal ticker, for the chart in the side panel.
interface Env { DB: D1Database; }

const TICKER_RE = /^[A-Za-z0-9.^=-]{1,20}$/;

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const ticker = new URL(request.url).searchParams.get('ticker');
  if (!ticker || !TICKER_RE.test(ticker)) return Response.json({ error: 'bad ticker' }, { status: 400 });
  try {
    const row = await env.DB.prepare('SELECT series FROM signal_series WHERE ticker = ?')
      .bind(ticker).first<{ series: string }>();
    if (!row) return Response.json({ error: 'no series' }, { status: 404 });
    return new Response(row.series, { headers: { 'content-type': 'application/json' } });
  } catch (e) {
    // Before the first scan that writes candles the table does not exist: that is "no data".
    if (e instanceof Error && /no such table/i.test(e.message)) return Response.json({ error: 'no series' }, { status: 404 });
    throw e;
  }
};
