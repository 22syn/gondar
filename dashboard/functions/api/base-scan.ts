// dashboard/functions/api/base-scan.ts
// Weekly base-before-breakout scan. Reads only base_scan / base_scan_meta: this
// endpoint never touches lean_signals, so the two methods stay separate.
import {
  buildBaseScanDatesQuery, buildBaseScanRowsQuery, buildBaseScanMetaQuery,
  pickDate, shapePayload, EMPTY_PAYLOAD,
  type BaseScanRow, type BaseScanMetaRow,
} from '../../src/baseScan.js';

interface Env { DB: D1Database; }

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const requested = new URL(request.url).searchParams.get('date');
  try {
    const dq = buildBaseScanDatesQuery();
    const dateRes = await env.DB.prepare(dq.sql).bind(...dq.params).all<{ scan_date: string }>();
    const dates = (dateRes.results ?? []).map((r) => r.scan_date);
    const date = pickDate(requested, dates);
    if (!date) return Response.json(EMPTY_PAYLOAD);

    const rq = buildBaseScanRowsQuery(date);
    const mq = buildBaseScanMetaQuery(date);
    const [rowRes, metaRes] = await Promise.all([
      env.DB.prepare(rq.sql).bind(...rq.params).all<BaseScanRow>(),
      env.DB.prepare(mq.sql).bind(...mq.params).all<BaseScanMetaRow>(),
    ]);
    return Response.json(shapePayload(date, dates, rowRes.results ?? [], (metaRes.results ?? [])[0]));
  } catch (e) {
    // Before the first Saturday scan the tables do not exist yet: that is "no data", not an error.
    if (e instanceof Error && /no such table/i.test(e.message)) return Response.json(EMPTY_PAYLOAD);
    throw e;
  }
};
