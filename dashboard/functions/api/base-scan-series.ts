// dashboard/functions/api/base-scan-series.ts
// Weekly chart series of a base scan: one candidate (?ticker=) or every candidate of the date.
import { buildBaseScanAllSeriesQuery, buildBaseScanSeriesQuery, isValidDate, parseAllSeries, parseSeries } from '../../src/baseScan.js';

interface Env { DB: D1Database; }

const TICKER_RE = /^[A-Za-z0-9.^=-]{1,20}$/;

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const q = new URL(request.url).searchParams;
  const date = q.get('date');
  const ticker = q.get('ticker');
  if (!isValidDate(date) || (ticker !== null && !TICKER_RE.test(ticker))) {
    return Response.json({ error: 'bad date or ticker' }, { status: 400 });
  }
  try {
    if (ticker === null) {
      const aq = buildBaseScanAllSeriesQuery(date);
      const all = await env.DB.prepare(aq.sql).bind(...aq.params).all<{ ticker: string; series: string }>();
      return Response.json({ series: parseAllSeries(all.results ?? []) });
    }
    const sq = buildBaseScanSeriesQuery(date, ticker);
    const res = await env.DB.prepare(sq.sql).bind(...sq.params).all<{ series: string }>();
    const series = parseSeries((res.results ?? [])[0]?.series);
    if (!series) return Response.json({ error: 'no series' }, { status: 404 });
    return Response.json(series);
  } catch (e) {
    if (e instanceof Error && /no such table/i.test(e.message)) {
      return ticker === null ? Response.json({ series: {} }) : Response.json({ error: 'no series' }, { status: 404 });
    }
    throw e;
  }
};
