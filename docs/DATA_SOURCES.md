# Historical timetable source

The local file is `data/Train_details_22122017.csv`. Its SHA-256 is `ca6b9a677212601e303f8ba8ea3f7639133a9ffa7f6208649cbae3140de84235`. The resource title identifies the timetable as of **1 November 2017**. The supplied publication date is **24 January 2018**. The parent catalog separately displays 24 January 2018 as its update date. Neither date establishes current service. [Official resource](https://www.data.gov.in/resource/indian-railways-time-table-trains-available-reservation-01112017) · [Official catalog](https://data.gov.in/catalog/indian-railways-train-time-table)

## Attribution and licence verification

Ministry of Railways, Government of India, 2018, *Indian Railways Time Table for trains available for reservation as on 01.11.2017*, Open Government Data Platform India, 24/01. [Resource URL](https://www.data.gov.in/resource/indian-railways-time-table-trains-available-reservation-01112017)

The published GODL attribution format calls for a licence statement and link after the above citation. The portal footer identifies **Government Open Data Licence–India**, while the portal terms defer to each resource’s licence field. The resource page available during review did not expose that field. Treat GODL-India as the indicated portal licence pending individual confirmation. Do not publish the raw CSV or a database dump until that field has been verified. [GODL–India and section 5 attribution template](https://data.gov.in/Godl) · [Portal terms](https://data.gov.in/terms-of-use)

Obtain the CSV independently from the official resource and compare its checksum before relying on the measured audit. The run used the local file provided by the user's existing RailwayX checkout. No external live railway data was used.

The CSV supplies historical station codes, names, ordered timings and cumulative route distances. Operating days, coach configurations, berths, prices and reservation state are simulated by RailwayX. The public demo has a separate synthetic dataset. The optional private historical demo derives its catalog from a locally provided file.

## Data import

The public clone and any future hosted demo can use the synthetic fixtures described in [Setup](SETUP.md). It does not include the raw CSV, a derived curated roster, historical route rows, a generated report or a database dump.

To use the optional historical catalog privately, obtain the CSV from the official source above and put it at `data/Train_details_22122017.csv`. Set `REFERENCE_BOOKABLE_TRAINS` in an ignored local environment or terminal to a comma-separated list of exact train numbers selected from your copy. Use at most 40 for the initial reference import. Then run:

```powershell
npm.cmd run reference:import
npm.cmd run reservation:setup
npm.cmd run reservation:demo
```

The first command imports into the isolated `railwayx_realdata_dev` database. CSV validation checks station sequence, endpoint and timing consistency and preserves exact source train identifiers. Repeat imports with the same fingerprint reuse the catalog. The second initializes the separate reservation copy only when needed, preserving earlier local databases. The last command extends the 30-day IST calendar and applies the local selection. A populated reservation copy can reuse its visible roster if it has at most 60 selected reference trains. An uncurated copy requires an explicit local selection. Do not share the input, selection, report or imported database.

## Private import observations

The previous validated private import covered 10,164 trains, 8,127 stations and 177,542 ordered stops. These are aggregate observations, while the source records stay local. The private curation run exposed 50 trains, 338 stations and 1,245 stops. Dated inventory, coaches, schedules of operation and prices are simulated.

## RailwayX demonstration routes

Use the codes and dates printed by the synthetic setup command for a public clone. For a private historical catalog, use the station pairs shown by your own imported data.
