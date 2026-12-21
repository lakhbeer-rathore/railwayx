# Historical timetable source

The local file is `data/Train_details_22122017.csv`. Its SHA-256 is `ca6b9a677212601e303f8ba8ea3f7639133a9ffa7f6208649cbae3140de84235`. The resource title identifies the timetable as of **1 November 2017**. The supplied publication date is **24 January 2018**. The parent catalog separately displays 24 January 2018 as its update date. Neither date establishes current service. [Official resource](https://www.data.gov.in/resource/indian-railways-time-table-trains-available-reservation-01112017) · [Official catalog](https://data.gov.in/catalog/indian-railways-train-time-table)

## Attribution and licence verification

Ministry of Railways, Government of India, 2018, *Indian Railways Time Table for trains available for reservation as on 01.11.2017*, Open Government Data Platform India, 24/01. [Resource URL](https://www.data.gov.in/resource/indian-railways-time-table-trains-available-reservation-01112017)

The published GODL attribution format calls for a licence statement and link after the above citation. The portal footer identifies **Government Open Data Licence–India**, while the portal terms defer to each resource’s licence field. The resource page available during review did not expose that field. Treat GODL-India as the indicated portal licence pending individual confirmation. Do not publish the raw CSV or a database dump until that field has been verified. [GODL–India and section 5 attribution template](https://data.gov.in/Godl) · [Portal terms](https://data.gov.in/terms-of-use)

Obtain the CSV independently from the official resource and compare its checksum before relying on the measured audit. The run used the local file provided by the user's existing RailwayX checkout. No external live railway data was used.

The CSV supplies historical station codes, names, ordered timings and cumulative route distances. Operating days, coach configurations, berths, prices and reservation state are simulated by RailwayX. The current demo exposes 50 validated services and retains the complete historical import separately.

## Data import

Phase 13 uses a dedicated snapshot of the historical database. Repeat `npm.cmd run reservation:setup` to verify the snapshot and migrate it, then `npm.cmd run reservation:demo` to refresh the simulated window. The curated 50 trains expose 338 stations and 1,245 validated stops. The full reference data remains in the historical database and in the dedicated copy. [Curated routes](DATA_SOURCES.md#railwayx-demonstration-routes)

Save the file from the official resource above as `data/Train_details_22122017.csv` and run:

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

The populated database measured **42 MB** with **1,296 simulated berths and 360 dated journeys**. A same-checksum rerun skipped catalog writes and added zero journeys.

Representative warm local `EXPLAIN (ANALYZE, BUFFERS)` execution samples were 8.734 ms for station text lookup, 0.637 ms for ordered [local reference example omitted] to historical [local reference example omitted] route matching and 6.224 ms for a segment eligibility read over 48 Sleeper berths. These are single statement samples and exclude HTTP and network latency. The station lookup is a bounded, paginated substring scan over roughly 8,000 rows. The inverse station/route index serves the ordered-stop join. Original search cache hits and fallback remain covered by Redis integration tests. Expanded boarding-date and reference queries read PostgreSQL directly, as do availability and allocation.

## Bounded simulated inventory

All valid trains remain searchable as historical reference. A bounded allowlist of 12 services supplies the default simulated reservation catalog. Set `REFERENCE_BOOKABLE_TRAINS` to a comma-separated list of at most 40 exact source numbers. Each selected train gets 30 daily origin dates from today in IST and a shared coach layout. Set `REFERENCE_COACH_TEMPLATES=SL:2x24,3A:2x24,2A:1x12` to configure the number of coaches and berths per coach for each class, bounded to four coaches and 72 berths per class per coach. Provisioning preserves existing coach and berth rows. Inventory generation uses its own PostgreSQL advisory lock and the existing natural keys. Earlier journeys and booked seats remain available for historical lookup when a window rolls. The two RAC slots per journey are shared across classes. The waiting list is unbounded under the portfolio policy.

To reproduce the standalone importer and parallel provisioning test, choose a fresh name such as `railwayx_reference_demo_test`. Set `TEST_DB_NAME` to it, run `node db/setup.js test`, then run `npm.cmd run test:reference`. The test imports a tiny generated fixture, checks quarantine and duplicate handling, and exercises two provisioning transactions against the same train.

After verification, setting `DB_NAME=railwayx_realdata_dev` in the ignored local environment enables the historical calendar with the existing `portfolio:api` command. Earlier development databases remain separate.

## RailwayX demonstration routes

Run `npm.cmd run reservation:demo` to extend the calendar, then search by boarding date in the next 30 days in IST. Each route below was checked against ordered stops in the copied 2017 catalog. Trains retain their original source identifiers and complete imported routes. Codes such as `[local reference example omitted]` are historical. The full selection is defined in [curated-reservations.js](../db/curated-reservations.js).


The selection prioritizes Indore connections and routes between major cities. Daily departures, coach composition, fares and bookable inventory are simulated. The times and stop order come from a historical timetable. Every selected train has SL, 3A and 2A inventory and two shared RAC slots per departure.
