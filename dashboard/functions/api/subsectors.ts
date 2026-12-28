// dashboard/functions/api/subsectors.ts
//
// GET /api/subsectors — { TICKER: subSector }. The label belongs to the ticker,
// not to a scan date, so one map serves every table and every past day.
interface Env { DB: D1Database; }

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const { results } = await env.DB.prepare('SELECT ticker, sub_sector FROM ticker_meta')
      .all<{ ticker: string; sub_sector: string }>();
    return Response.json(Object.fromEntries((results ?? []).map((r) => [r.ticker, r.sub_sector])));
  } catch (e) {
    // Before the first scan writes the table: no labels, not an error.
    if (e instanceof Error && /no such table/i.test(e.message)) return Response.json({});
    throw e;
  }
};
