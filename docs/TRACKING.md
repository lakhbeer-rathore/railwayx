# Simulated train tracking

Phase 12 historical journeys return `source: "HISTORICAL_TIMETABLE"` and the selected `clockMode`. The projection uses cumulative route distance for progress and estimated leg speed. Geographic coordinates are null for these journeys. Legacy simulated stations retain their synthetic coordinates. The provider prepares a route, produces a snapshot and reports station crossings, so a future authorized source can supply the same downstream Socket.IO updates.

Tracking is public and read-only. All locations are synthetic, and every tracking snapshot carries `simulated: true`. No railway feeds, map services or passenger data are involved.

## Run the browser demo

1. Point DB_NAME in your local environment at a dedicated development database ending in _dev. Run `node db/setup.js dev` and copy one of the scheduled journey IDs from its fixture output.
2. In the same PowerShell session, set `$env:TRACKING_MODE = 'demo'`, `$env:TRACKING_TIME_SCALE = '60'` and `$env:TRACKING_DELAY_MINUTES = '2'`. Start with `node server.js`.
3. Open `http://localhost:3000/tracking/?journey=<id>`, adjust the port if needed, and click **Subscribe**. Two tabs can show the same journey or different journeys. **Unsubscribe** stops the stream. Restart the server to replay the demo from the origin.

## REST API

All three endpoints return `{ success: true, data: ... }`. IDs must be positive. Unknown journeys return 404. Missing or misordered timetable data returns 422 with `TRACKING_TIMETABLE_UNAVAILABLE`.

| GET path | Payload |
| --- | --- |
| `/api/tracking/:journeyId` | Full current snapshot |
| `/api/tracking/:journeyId/progress` | Journey status, percentage and ordered stops. Each stop has metadata, synthetic coordinates, schedule and progress status. |
| `/api/tracking/:journeyId/eta` | Next station, scheduled and estimated arrival, delay, live countdown, movement status and timestamps |

A snapshot includes `journeyId`, `simulated`, `latitude`, `longitude`, `speedKmh`, `lastStation`, `nextStation`, `scheduledArrivalAt`, `estimatedArrivalAt`, `etaSeconds`, `delayMinutes`, `progressPercent`, `simulatedAt`, `timestamp` and `movementStatus`. Station objects contain `id`, `code`, `name` and `sequence`. Movement states are SCHEDULED, MOVING, AT_STATION, COMPLETED and CANCELLED. Terminal snapshots have no next-station ETA. A cancelled journey uses the origin and zero progress because the schedule has no cancellation location.

## Socket.IO protocol

Connect on the same origin and default `/socket.io` path. For another browser origin, use the exact comma-separated `TRACKING_ALLOWED_ORIGINS` setting. Native clients without an Origin header can connect to the public service. There is no client event for simulation control.

| Direction | Event | Payload |
| --- | --- | --- |
| Client → server | `journey:subscribe`, `journey:unsubscribe` | `{ journeyId }`. Optional acknowledgement returns `{ ok: true, journeyId }` or `{ ok: false, code, message }`. |
| Server → client | `tracking:snapshot` | Initial snapshot, delivered before the first room update. Terminal journeys only send this snapshot when subscribed. |
| Server → client | `tracking:position` | Best-effort snapshot during active simulation. |
| Server → client | `tracking:arrival`, `tracking:departure` | `{ journeyId, station, simulatedAt, simulated: true }`. |
| Server → client | `tracking:eta` | Full snapshot after a change to the next expected arrival. |
| Server → client | `tracking:completed`, `tracking:cancelled` | Terminal snapshot. Room updates cease after this event. |
| Server → client | `tracking:error` | `{ ok: false, code, message }` for invalid, unsupported or excessive requests. |

Each socket may follow five journeys and send 30 messages per 10 seconds. The service limits concurrent transports and active journey simulations to 256 each. An excessive message rate disconnects the socket. Duplicate subscriptions to an active room are idempotent. After reconnecting, subscribe again for a fresh snapshot. Events missed during disconnects are not replayed.

## Clock and state

Server-side mode defaults to `timetable`, with `TRACKING_TIME_SCALE=1`, `TRACKING_INTERVAL_MS=2000` and `TRACKING_DELAY_MINUTES=0`. Timetable source dates are scheduled origin dates in IST. Existing station day offsets handle overnight service. Location interpolates across straight synthetic legs, and speed reflects simulated schedule time. Progress weights each route leg equally.

Estimated arrival is the scheduled arrival translated by the configured delay on the simulated timetable. `etaSeconds` is the wall-clock countdown at the configured simulation speed. In demo mode the clock anchors to process startup plus `TRACKING_DEMO_LEAD_SECONDS`, which defaults to 10. Schedule and estimated timestamps still use the simulated timetable. `timestamp` measures when the app generated the projection, while `simulatedAt` describes its modeled journey time.

PostgreSQL supplies routes and journey status. An in-memory map retains only active room progress, and a single scheduler stops advancing terminal or unsubscribed journeys. Timetable mode can reconstruct immediately after restart. Demo mode resets on restart. Redis remains optional for HTTP caching and rate limits, and tracking has no Redis dependency. Multiple instances would need an explicit shared simulation clock, one event producer per journey, and a Socket.IO adapter for room fan-out.
