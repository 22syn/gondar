# Known bad rows in oos_log.csv

Until 2026-12-08 a row was dated by the scan date even when the data behind it
ended earlier. The rows are left as logged (frozen record). Treat these as stale
when scoring:

| scan_date in the log | data actually from |
|---|---|
| 2026-11-20, 11-23, 11-24, 11-25, 11-27, 11-30, 12-01, 12-02 | 2026-11-19 |
| 2026-12-04 | 2026-12-03 |
| 2026-12-07 | 2026-12-04 |
| 2026-08-26, 09-15, 09-16, 10-09, 10-12, 10-13, 10-14 | one trading day earlier |

Older rows could not be checked in full, so absence from this table does not
prove a row is current.
