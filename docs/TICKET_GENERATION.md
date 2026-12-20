# PDF ticket generation

The owner-only `GET /api/bookings/:id/ticket` endpoint loads the same PostgreSQL projection as ID and PNR reads. [Booking controller](../src/controllers/bookings.controller.js) · [PDF renderer](../src/tickets/pdf.js)

PDFKit renders an A4 document in memory with the PNR, booking reference, historical schedule, boarding and arrival dates, current passenger allocation, cancellation and fare details. The response uses a sanitized filename and `Cache-Control: no-store`. Pending bookings must be confirmed before downloading a ticket. The browser can download from details, history or an authenticated PNR lookup. The email worker can attach a fresh ticket.

The ticket carries the demonstration disclaimer. The bundled standard PDF font has limited script coverage. Passenger names using scripts outside that font's encoding may need a future licensed Unicode font.
