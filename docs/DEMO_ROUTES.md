# RailwayX demonstration routes

Run `npm.cmd run reservation:demo` to extend the calendar, then search by boarding date in the next 30 days in IST. Each route below was checked against ordered stops in the copied 2017 catalog. Trains retain their original source identifiers and complete imported routes. Codes such as `[local reference example omitted]` are historical. The full selection is defined in [curated-reservations.js](../db/curated-reservations.js).


The selection prioritizes Indore connections and routes between major cities. Daily departures, coach composition, fares and bookable inventory are simulated. The times and stop order come from a historical timetable. Every selected train has SL, 3A and 2A inventory and two shared RAC slots per departure.
