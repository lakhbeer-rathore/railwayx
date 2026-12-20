# Import the historical timetable

Save the file from the [official resource](DATA_SOURCES.md) as `data/Train_details_22122017.csv` and run:

```powershell
npm.cmd ci
npm.cmd run reference:import
```

The setup targets only loopback PostgreSQL database `railwayx_realdata_dev`, creates it with the existing database provisioning mechanism and applies versioned migrations. A catalog already populated without the import ledger is refused. A completed import with an identical SHA-256 is reused. For any different snapshot use a separate database. Import writes occur in one transaction, serialized by a database advisory lock. A failed transaction leaves the previous catalog intact and may be retried. Reports are written locally to `data/import-report.json`.

The CSV is streamed into temporary PostgreSQL staging in 1,000-row batches. The importer processes 64 train numbers at a time. It normalizes whitespace and station codes, checks the advertised ends against each ordered route, rejects gaps or conflicting positions, and removes identical normalized records. It strips endpoint arrival/departure placeholders, rolls the clock forward a day when the next event is earlier than the preceding event, and preserves the printed train number text, including leading zeros. City and state are empty because the source does not supply them. Stop distances must be non-decreasing and start at zero. Station names use the most frequent stop spelling, with a stable tie break. Repeated visits are quarantined because a station-code query alone cannot identify the intended visit.

## Observed audit

| Metric | Count |
| --- | ---: |
| Nonblank data records | 186,124 |
| Valid distinct train number strings before route validation | 11,112 |
| Distinct normalized stop station codes before route validation | 8,151 |
| Missing fields | 0 |
| Duplicate normalized records | 0 |
| Individually malformed records | 10 |
| Invalid clock values | 5 |
| Invalid train numbers | 5 |
| Routes with invalid or conflicting positions | 5 |
| Inconsistent train names | 0 |
| Stop codes with inconsistent normalized stop names | 0 |
| Repeated station visits after deduplication | 20 routes |
| Routes with inconsistent cumulative distance | 0 |
| Routes with conflicting endpoints | 923 |
| Imported overnight routes | 2,516 |
| Quarantined routes | 948 |
| Total rejected rows | 8,582 |
| Imported trains / stations / stops | 10,164 / 8,127 / 177,542 |

Route flags can overlap. The rejection report lists invalid input line numbers and quarantined train numbers with reason flags. The first run took 49,535 ms through catalog insert and reported Node RSS of 59 MiB at that point. RSS is a point measurement and excludes PostgreSQL.

## Bounded simulated inventory

All valid trains remain searchable as historical reference. A bounded allowlist of 12 services supplies the default simulated reservation catalog. Set `REFERENCE_BOOKABLE_TRAINS` to a comma-separated list of at most 40 exact source numbers. Each selected train gets 30 daily origin dates from today in IST and a shared coach layout. By default it gets two 24-berth Sleeper coaches, two 24-berth 3AC coaches and one 12-berth 2AC coach. The template is centralized in `db/reference-inventory.js`. Inventory generation uses its own PostgreSQL advisory lock and the existing natural keys. Earlier journeys and booked seats remain available for historical lookup when a window rolls. The two RAC slots per journey are shared across classes. The waiting list is unbounded under the portfolio policy.

After verification, setting `DB_NAME=railwayx_realdata_dev` in the ignored local environment enables the historical calendar with the existing `portfolio:api` command. Earlier development databases remain separate.
