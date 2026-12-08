# Desktop database performance

Measured 8 December 2026 on Linux x64, Intel Core i5-10210U, Electron Node 24.18.0. This is a synthetic encrypted SQLCipher database with 2,000 members, 200,000 attendance rows and 100,000 payments. The fixture uses no live data, photos, messaging or cloud connections. Timings cover database operations and backup I/O in the test process. Windows, renderer, IPC transfer, and real-gym media timings remain unmeasured.

From the root on Linux:

```bash
ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron scripts/seed.js
```

The script creates its own temporary directory, checks row counts, and removes the database and backup when finished.

| Operation | Samples | Median (ms) | p95 (ms) |
| --- | ---: | ---: | ---: |
| Seed all rows | 1 | 10,450.72 | 10,450.72 |
| Member list metadata | 12 | 58.33 | 89.64 |
| Daily closing | 12 | 1.14 | 9.69 |
| Attendance by day | 12 | 2.10 | 14.96 |
| Attendance per member | 12 | 0.16 | 0.55 |
| Payments per member | 12 | 0.43 | 0.80 |
| Member expiry range | 12 | 0.33 | 0.66 |
| Create and verify an encrypted v2 archive | 1 | 7,473.63 | 7,473.63 |

SQLite chose the attendance date index, attendance member/date index, payment member index, and covering expiry index for the corresponding queries. The migration regression also checks payment-date index selection and confirms that existing duplicate phone records survive migration. The one-run measurements describe observed elapsed time.

## Attendance report pagination

A second run on the same Linux host requested a range containing all 200,000 attendance rows. The first request returned 50 records, full date totals, and the peak-hour summary. Moving to the next page fetched records and a count without recomputing the hourly summary. Member tables, today’s log, and attendance history render 50 rows at a time. The attendance report reads full-range export data only when the Owner chooses CSV, PDF, or Print.

| Operation | Samples | Median (ms) | p95 (ms) |
| --- | ---: | ---: | ---: |
| Full attendance range summary and first page | 5 | 1,237.88 | 1,366.58 |
| Attendance range detail page | 5 | 40.24 | 90.04 |
