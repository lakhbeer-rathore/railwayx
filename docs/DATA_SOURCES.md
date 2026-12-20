# Historical timetable source

The local file is `data/Train_details_22122017.csv`. Its SHA-256 is `ca6b9a677212601e303f8ba8ea3f7639133a9ffa7f6208649cbae3140de84235`. The resource title identifies the timetable as of **1 November 2017**. The supplied publication date is **24 January 2018**. The parent catalog separately displays 24 January 2018 as its update date. Neither date establishes current service. [Official resource](https://www.data.gov.in/resource/indian-railways-time-table-trains-available-reservation-01112017) · [Official catalog](https://data.gov.in/catalog/indian-railways-train-time-table)

## Attribution and licence verification

Ministry of Railways, Government of India, 2018, *Indian Railways Time Table for trains available for reservation as on 01.11.2017*, Open Government Data Platform India, 24/01. [Resource URL](https://www.data.gov.in/resource/indian-railways-time-table-trains-available-reservation-01112017)

The published GODL attribution format calls for a licence statement and link after the above citation. The portal footer identifies **Government Open Data Licence–India**, while the portal terms defer to each resource’s licence field. The resource page available during review did not expose that field. Treat GODL-India as the indicated portal licence pending individual confirmation. Do not publish the raw CSV or a database dump until that field has been verified. [GODL–India and section 5 attribution template](https://data.gov.in/Godl) · [Portal terms](https://data.gov.in/terms-of-use)

Obtain the CSV independently from the official resource and compare its checksum before relying on the measured audit. The run used the local file provided by the user's existing RailwayX checkout. No external live railway data was used.

The CSV supplies historical station codes, names, ordered timings and cumulative route distances. Operating days, coach configurations, berths, prices and reservation state are simulated by RailwayX. Imported tracking uses ordered stops and distances and never treats generated coordinates as observations.
