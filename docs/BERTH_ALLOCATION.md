# Automatic group berth allocation

## Problem statement

Concurrency-safe, segment-aware railway reservation with efficient berth utilization, automatic group allocation and automated reservation queue management.

Submit one to six passengers to `POST /api/bookings` with an `allocation` object. Choose `SL`, `3A` or `2A`. Leave `seatId` out of every passenger, and send an optional `berthPreference` such as `LOWER` or `SIDE UPPER`. Passenger name and age are required. Gender remains optional. The original manual request shape is still supported.

## Ranking and transaction

1. Take the existing journey row lock and apply any eligible earlier queue promotion in the same transaction. Resolve the two stops to a half-open interval `[boarding, alighting)`.
2. Query seats for the chosen class. Exclude held and confirmed assignments whose ranges overlap this segment. Adjacent segments can reuse the same berth.
3. Compare the class pool, individual coach pools, and contiguous windows in a coach when nearby berths are preferred. For each candidate, match explicit berth types first, then fill flexible passengers. Rank by number seated, fewer coaches when requested, more matching preferences, then smaller within-coach berth-number spans when requested. Stable coach and seat ordering breaks ties. Berth numbers approximate proximity.
4. A fully seated group gets one PNR and an expiring hold. Confirming requires every hold to be valid and creates a single confirmed group. If full seating is required, or queue acceptance is off, a shortage returns `409 INSUFFICIENT_BERTHS` and the transaction rolls back.
5. With queue acceptance and a shortage, assign available berths as confirmed and send the others through the existing RAC and waiting-list promotion. Matching class and segment remain mandatory. An eligible seat matching a queued preference wins over alternatives when possible. Queued passengers use the established journey-level priority order.

Preference order, same coach and proximity are best efforts. Requiring full seating means no queue fallback and still requires confirmation before expiry. The journey lock serializes the application’s allocation decisions and PostgreSQL’s partial GiST exclusion constraint prevents overlapping active assignments even if another write path skips that lock. A conflicting write outside the allocator returns the existing seat conflict response. PNR collisions retain the existing bounded retry. Cancellation and expiry preserve history and run queue promotion using the same journey lock order.

## Availability and ticket display

Class availability counts full berths free for the requested segment in PostgreSQL. RAC slots and waiting-list counts are shared across the journey and are displayed once. A RAC slot is standby and does not claim a full berth. Queue positions are snapshots. Availability is advisory until a database transaction commits. Fare remains a simulated flat ₹500 per passenger. There is no payment.

Tickets include the train number, boarding date, travel segment and passenger-level allocation. A queued record can show the requested class and either a RAC slot or its waiting-list position. Refresh to see later promotion, or download the latest [PDF ticket](TICKET_GENERATION.md). Cancelling selected passengers retains the same PNR and releases only their allocations. See [refund and cancellation policy](CANCELLATION_AND_REFUNDS.md).
