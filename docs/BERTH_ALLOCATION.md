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

Tickets include the train number, boarding date, travel segment and passenger-level allocation. A queued record can show the requested class and either a RAC slot or its waiting-list position. Refresh to see later promotion, or download the latest [PDF ticket](BERTH_ALLOCATION.md#pdf-ticket-generation). Cancelling selected passengers retains the same PNR and releases only their allocations. See [refund and cancellation policy](BERTH_ALLOCATION.md#passenger-cancellation-and-simulated-refunds).

## Passenger cancellation and simulated refunds

`POST /api/bookings/:id/cancel-passengers` accepts distinct passenger IDs belonging to the authenticated booking. Use `PATCH /api/bookings/:id/cancel` to cancel every remaining passenger. Held, confirmed, RAC and waiting-list passengers can be cancelled. The UI shows the selected refund before submitting. Expired holds cannot be cancelled again.

The [booking service](../src/services/bookings.service.js) locks the journey and booking, checks the selected IDs, records one ledger entry per passenger, releases only those allocations, recomputes the active group's status, enqueues email and runs queue promotion in the same transaction. Repeating the request returns the current details without a second refund. The booking retains its PNR and released passengers stay visible. The group status reflects remaining reservations and the cancellation count indicates partial cancellation. With every passenger cancelled, the booking status becomes CANCELLED.

The demo uses zero cancellation fee and refunds the cancelled passenger's original share in integer paise. The original total remains immutable. Any remainder from splitting older booking totals goes to passengers in ID order. Migration 009 enforces the passenger-to-booking relationship, one ledger record per passenger and `fare_paise = fee_paise + refund_paise`. Earlier historical cancellations can lack refund records. No refund is sent to a payment provider.

## PDF ticket generation

The owner-only `GET /api/bookings/:id/ticket` endpoint loads the same PostgreSQL projection as ID and PNR reads. [Booking controller](../src/controllers/bookings.controller.js) · [PDF renderer](../src/tickets/pdf.js)

PDFKit renders an A4 document in memory with the PNR, booking reference, historical schedule, boarding and arrival dates, current passenger allocation, cancellation and fare details. The response uses a sanitized filename and `Cache-Control: no-store`. Pending bookings must be confirmed before downloading a ticket. The browser can download from details, history or an authenticated PNR lookup. The email worker can attach a fresh ticket.

The ticket carries the demonstration disclaimer. The bundled standard PDF font has limited script coverage. Passenger names using scripts outside that font's encoding may need a future licensed Unicode font.
