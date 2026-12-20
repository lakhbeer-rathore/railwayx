const { enqueueBookingMail } = require("../mail/bookingEvents");

// Call under the journey row lock. Cancellation, expiry and admission share this order.
async function promoteReservations(client, journeyId, newBookingId = null) {
  const journey = await client.query(`
    SELECT train_id, rac_capacity FROM train_journeys WHERE id = $1 AND status = 'SCHEDULED'
  `, [journeyId]);
  if (!journey.rowCount) return;

  const { train_id: trainId, rac_capacity: capacity } = journey.rows[0];
  const changed = new Set(newBookingId ? [newBookingId] : []);

  // Pick the oldest eligible passenger (RAC first) and one suitable, available berth.
  while (true) {
    const promoted = await client.query(`
      WITH next_passenger AS (
        SELECT q.id, candidate.id AS seat_id
        FROM booking_passengers q
        CROSS JOIN LATERAL (
          SELECT s.id FROM seats s JOIN coaches c ON c.id = s.coach_id
          WHERE c.train_id = $2 AND c.coach_class = q.requested_coach_class
            AND NOT EXISTS (
              SELECT 1 FROM booking_passengers bp
              WHERE bp.journey_id = $1 AND bp.seat_id = s.id
                AND bp.seat_assignment_status IN ('HELD', 'CONFIRMED')
                AND bp.travel_segment && q.travel_segment
            )
          ORDER BY (s.id = q.requested_seat_id) DESC,
            (s.berth_type = (SELECT berth_type FROM seats WHERE id = q.requested_seat_id)) DESC NULLS LAST,
            s.id LIMIT 1
        ) candidate
        WHERE q.journey_id = $1 AND q.seat_assignment_status IN ('RAC', 'WAITLISTED')
        ORDER BY CASE WHEN q.seat_assignment_status = 'RAC' THEN 0 ELSE 1 END, q.id
        LIMIT 1
      )
      UPDATE booking_passengers bp
      SET seat_id = next_passenger.seat_id, seat_assignment_status = 'CONFIRMED', rac_slot = NULL
      FROM next_passenger
      WHERE bp.id = next_passenger.id RETURNING bp.booking_id,bp.id
    `, [journeyId, trainId]);
    if (!promoted.rowCount) break;
    const { booking_id: bookingId, id: passengerId } = promoted.rows[0];
    changed.add(bookingId);
    if (bookingId !== newBookingId) await enqueueBookingMail(client,"BERTH_PROMOTION",bookingId,[passengerId]);
  }

  // Fill each free RAC slot once, pairing lowest slot numbers with oldest waiting passengers.
  const admitted = await client.query(`
    WITH free_slots AS (
      SELECT slot, row_number() OVER (ORDER BY slot) AS rank
      FROM generate_series(1, $2::integer) AS slot
      WHERE NOT EXISTS (
        SELECT 1 FROM booking_passengers bp
        WHERE bp.journey_id = $1 AND bp.seat_assignment_status = 'RAC' AND bp.rac_slot = slot
      )
    ), waiting AS (
      SELECT id, row_number() OVER (ORDER BY id) AS rank
      FROM booking_passengers
      WHERE journey_id = $1 AND seat_assignment_status = 'WAITLISTED'
      ORDER BY id LIMIT $2
    )
    UPDATE booking_passengers bp SET rac_slot = free_slots.slot, seat_assignment_status = 'RAC'
    FROM waiting JOIN free_slots USING (rank)
    WHERE bp.id = waiting.id RETURNING bp.booking_id,bp.id
  `, [journeyId, capacity]);
  for (const row of admitted.rows) {
    changed.add(row.booking_id);
    if (row.booking_id !== newBookingId) await enqueueBookingMail(client,"RAC_PROMOTION",row.booking_id,[row.id]);
  }
  if (!changed.size) return;
  await summarizeBookings(client,[...changed]);
}

async function summarizeBookings(client, bookingIds) {
  await client.query(`
    WITH summaries AS (
      SELECT b.id AS booking_id, CASE
        WHEN count(bp.id) = 0 THEN 'CANCELLED'
        WHEN bool_or(bp.seat_assignment_status = 'HELD') THEN 'PENDING'
        WHEN bool_and(bp.seat_assignment_status = 'CONFIRMED') THEN 'CONFIRMED'
        WHEN bool_or(bp.seat_assignment_status = 'CONFIRMED') THEN 'PARTIAL'
        WHEN bool_or(bp.seat_assignment_status = 'RAC') THEN 'RAC'
        ELSE 'WAITLISTED'
      END AS status
      FROM bookings b LEFT JOIN booking_passengers bp ON bp.booking_id=b.id
        AND bp.seat_assignment_status <> 'RELEASED'
      WHERE b.id = ANY($1::integer[]) GROUP BY b.id
    )
    UPDATE bookings b SET booking_status = summaries.status
    FROM summaries WHERE b.id = summaries.booking_id
  `, [bookingIds]);
}

module.exports = { promoteReservations, summarizeBookings };
