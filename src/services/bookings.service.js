const crypto = require("node:crypto");
const pool = require("../db/db");
const { inTransaction } = require("../db/transaction");
const { HttpError } = require("../http");
const { resolveSegment } = require("./segments.service");
const { holdSeconds } = require("./holds.service");
const { promoteReservations } = require("./reservationQueue.service");
const { planAutomatic } = require("./berthAllocation.service");

const bookingFields = "id, user_id, journey_id, pnr, booking_status, total_amount, booked_at, travel_segment";
const pnrAttempts = 5;

async function insertPendingBooking(client, userId, journeyId, amount, segment) {
  for (let attempt = 0; attempt < pnrAttempts; attempt++) {
    const pnr = crypto.randomBytes(10).toString("hex").toUpperCase();
    const result = await client.query(`
      INSERT INTO bookings (user_id, journey_id, pnr, booking_status, total_amount, booked_at, travel_segment)
      VALUES ($1, $2, $3, 'PENDING', $4, statement_timestamp(), int4range($5, $6, '[)'))
      ON CONFLICT ON CONSTRAINT bookings_pnr_key DO NOTHING
      RETURNING ${bookingFields}
    `, [userId, journeyId, pnr, amount, segment.from_sequence, segment.to_sequence]);
    if (result.rowCount) return result.rows[0];
  }
  throw new HttpError(503, "Could not generate a unique PNR. Try again.", "PNR_RETRY_EXHAUSTED");
}

async function planManual(client, trainId, passengers, allowWaitlist) {
  const seatIds = passengers.map(passenger => passenger.seatId);
  const { rows } = await client.query(`
    SELECT s.id, c.coach_class FROM seats s JOIN coaches c ON c.id = s.coach_id
    WHERE c.train_id = $1 AND s.id = ANY($2::integer[])
  `, [trainId, seatIds]);
  if (rows.length !== seatIds.length) throw new HttpError(400, "Select distinct seats belonging to the journey train");
  const classes = new Map(rows.map(seat => [seat.id, seat.coach_class]));
  return passengers.map(passenger => ({
    ...passenger, seatId: allowWaitlist ? null : passenger.seatId,
    requestedSeat: allowWaitlist ? passenger.seatId : null,
    coachClass: allowWaitlist ? classes.get(passenger.seatId) : null,
    status: allowWaitlist ? "WAITLISTED" : "HELD",
  }));
}


async function createBooking({ userId, journeyId, passengers, requestedSegment, allowWaitlist, allocation }) {
  try {
    return await inTransaction(async client => {
      const journey = await client.query(`
        SELECT j.train_id FROM train_journeys j JOIN trains t ON t.id=j.train_id
        WHERE j.id = $1 AND j.status = 'SCHEDULED' AND t.catalog_visible FOR UPDATE OF j
      `, [journeyId]);
      if (!journey.rowCount) throw new HttpError(404, "Scheduled journey not found");
      const segment = await resolveSegment(client, journey.rows[0].train_id, requestedSegment);

      const user = await client.query("SELECT id FROM users WHERE id = $1", [userId]);
      if (!user.rowCount) throw new HttpError(404, "User not found");

      if (allocation) await promoteReservations(client, journeyId);
      const plan = allocation
        ? await planAutomatic(client, journeyId, journey.rows[0].train_id, segment, passengers, allocation, allowWaitlist)
        : await planManual(client, journey.rows[0].train_id, passengers, allowWaitlist);
      const booking = await insertPendingBooking(client, userId, journeyId, passengers.length * 500, segment);
      for (const passenger of plan) {
        await client.query(`
          INSERT INTO booking_passengers
            (booking_id, journey_id, seat_id, passenger_name, age, gender, seat_assignment_status,
             hold_expires_at, travel_segment, requested_seat_id, requested_coach_class)
          SELECT id, journey_id, $2, $3, $4, $5, $6::text,
            CASE WHEN $6::text = 'HELD' THEN booked_at + $7 * INTERVAL '1 second' END,
            travel_segment, $8, $9
          FROM bookings WHERE id = $1
        `, [booking.id, passenger.seatId, passenger.name, passenger.age, passenger.gender,
          passenger.status, holdSeconds, passenger.requestedSeat, passenger.coachClass]);
      }
      if (plan.some(passenger => passenger.status === "WAITLISTED")) {
        await promoteReservations(client, journeyId, booking.id);
      }

      const detail = await findBooking("id", booking.id, userId, client);
      return { ...detail, passengers: detail.passengers.map(row => ({ ...row, seatId: row.seat_id })) };
    });
  } catch (error) {
    if (error.code === "23P01" && error.constraint === "ex_active_journey_seat_segment") {
      throw new HttpError(409, "One or more selected seats are unavailable", "SEAT_CONFLICT");
    }
    throw error;
  }
}

async function findBooking(column, value, userId, db = pool) {
  // The column is selected by the service wrappers, while values are parameterized.
  const result = await db.query(`
    SELECT b.id, b.user_id, b.journey_id, b.pnr, b.booking_status, b.total_amount, b.booked_at,
           b.travel_segment, json_build_object('name', t.name, 'number',
             coalesce(t.reference_number, t.train_number::text),
             'origin_date', to_char(j.journey_date, 'YYYY-MM-DD'),
             'boarding_date', to_char(j.journey_date + coalesce(fs.departure_day, 0), 'YYYY-MM-DD')) AS train,
           json_build_object(
             'from', sf.code, 'to', st.code,
             'from_sequence', lower(b.travel_segment), 'to_sequence', upper(b.travel_segment)
           ) AS segment,
           COALESCE(json_agg(json_build_object(
             'passenger_id', bp.id, 'name', bp.passenger_name, 'age', bp.age,
             'gender', bp.gender, 'seat_id', bp.seat_id,
             'coach_class', coalesce(c.coach_class, bp.requested_coach_class),
             'coach_number', c.coach_number, 'seat_number', seat.seat_number, 'berth_type', seat.berth_type,
             'rac_slot', bp.rac_slot,
             'seat_assignment_status', bp.seat_assignment_status,
             'hold_expires_at', bp.hold_expires_at, 'travel_segment', bp.travel_segment,
             'requested_seat_id', bp.requested_seat_id, 'requested_coach_class', bp.requested_coach_class,
             'reservation_status', CASE
               WHEN bp.seat_assignment_status = 'RELEASED' AND b.booking_status IN ('CANCELLED', 'EXPIRED')
                 THEN b.booking_status
               ELSE bp.seat_assignment_status
             END,
             'waitlist_position', CASE WHEN bp.seat_assignment_status = 'WAITLISTED' THEN (
               SELECT count(*) FROM booking_passengers q
               WHERE q.journey_id = bp.journey_id AND q.seat_assignment_status = 'WAITLISTED' AND q.id <= bp.id
             ) END
           ) ORDER BY bp.id) FILTER (WHERE bp.id IS NOT NULL), '[]'::json) AS passengers
    FROM bookings b
    JOIN train_journeys j ON j.id = b.journey_id
    JOIN trains t ON t.id = j.train_id
    LEFT JOIN train_stations fs ON fs.train_id = j.train_id AND fs.sequence = lower(b.travel_segment)
    LEFT JOIN train_stations ts ON ts.train_id = j.train_id AND ts.sequence = upper(b.travel_segment)
    LEFT JOIN stations sf ON sf.id = fs.station_id
    LEFT JOIN stations st ON st.id = ts.station_id
    LEFT JOIN booking_passengers bp ON bp.booking_id = b.id
    LEFT JOIN seats seat ON seat.id = bp.seat_id
    LEFT JOIN coaches c ON c.id = seat.coach_id
    WHERE b.${column} = $1 AND b.user_id = $2
    GROUP BY b.id, j.id, t.id, fs.departure_day, sf.code, st.code
  `, [value, userId]);
  return result.rows[0] || null;
}

function getBookingById(id, userId) {
  return findBooking("id", id, userId);
}

function getBookingByPNR(pnr, userId) {
  return findBooking("pnr", pnr, userId);
}

async function listBookings(userId, beforeId, limit) {
  const result = await pool.query(`
    SELECT ${bookingFields}
    FROM bookings WHERE user_id = $1 AND ($2::integer IS NULL OR id < $2)
    ORDER BY id DESC LIMIT $3
  `, [userId, beforeId, limit]);
  return result.rows;
}

async function lockBooking(client, bookingId, userId) {
  await client.query(`
    SELECT j.id FROM train_journeys j JOIN bookings b ON b.journey_id = j.id
    WHERE b.id = $1 AND b.user_id = $2 FOR UPDATE OF j
  `, [bookingId, userId]);
  const result = await client.query(
    "SELECT booking_status, journey_id FROM bookings WHERE id = $1 AND user_id = $2 FOR UPDATE", [bookingId, userId]
  );
  if (!result.rowCount) throw new HttpError(404, "Booking not found");
  return result.rows[0];
}

async function setBookingStatus(client, bookingId, status) {
  const result = await client.query(`
    UPDATE bookings SET booking_status = $2 WHERE id = $1 RETURNING ${bookingFields}
  `, [bookingId, status]);
  return result.rows[0];
}

async function cancelBooking(bookingId, userId) {
  return inTransaction(async client => {
    const { booking_status: status, journey_id: journeyId } = await lockBooking(client, bookingId, userId);
    if (!["PENDING", "CONFIRMED", "PARTIAL", "RAC", "WAITLISTED"].includes(status)) {
      throw new HttpError(409, "Booking cannot be cancelled");
    }

    await client.query(`
      UPDATE booking_passengers
      SET seat_assignment_status = 'RELEASED', hold_expires_at = NULL, rac_slot = NULL
      WHERE booking_id = $1
    `, [bookingId]);
    const cancelled = await setBookingStatus(client, bookingId, "CANCELLED");
    await promoteReservations(client, journeyId);
    return cancelled;
  });
}

async function confirmBooking(bookingId, userId) {
  return inTransaction(async client => {
    const { booking_status: status } = await lockBooking(client, bookingId, userId);
    if (status !== "PENDING") {
      throw new HttpError(409, "Only pending bookings can be confirmed");
    }

    const passengers = await client.query(
      "SELECT id FROM booking_passengers WHERE booking_id = $1 FOR UPDATE", [bookingId]
    );
    if (!passengers.rowCount) throw new HttpError(409, "Booking has no passengers");

    const confirmed = await client.query(`
      UPDATE booking_passengers
      SET seat_assignment_status = 'CONFIRMED', hold_expires_at = NULL
      WHERE booking_id = $1 AND seat_id IS NOT NULL
        AND seat_assignment_status = 'HELD' AND hold_expires_at > statement_timestamp()
    `, [bookingId]);
    if (confirmed.rowCount !== passengers.rowCount) {
      throw new HttpError(409, "Every passenger must have an unexpired held seat", "INVALID_SEAT_HOLD");
    }

    return setBookingStatus(client, bookingId, "CONFIRMED");
  });
}

module.exports = { createBooking, getBookingById, getBookingByPNR, cancelBooking, confirmBooking, listBookings };
