const crypto = require("node:crypto");
const pool = require("../db/db");
const { HttpError } = require("../http");

const bookingFields = "id, user_id, journey_id, pnr, booking_status, total_amount, booked_at";
const pnrAttempts = 5;

async function inTransaction(work) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      releaseError = rollbackError;
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

async function insertPendingBooking(client, userId, journeyId, amount) {
  for (let attempt = 0; attempt < pnrAttempts; attempt++) {
    const pnr = crypto.randomBytes(10).toString("hex").toUpperCase();
    const result = await client.query(`
      INSERT INTO bookings (user_id, journey_id, pnr, booking_status, total_amount, booked_at)
      VALUES ($1, $2, $3, 'PENDING', $4, statement_timestamp())
      ON CONFLICT ON CONSTRAINT bookings_pnr_key DO NOTHING
      RETURNING ${bookingFields}
    `, [userId, journeyId, pnr, amount]);
    if (result.rowCount) return result.rows[0];
  }
  throw new HttpError(503, "Could not generate a unique PNR. Try again.", "PNR_RETRY_EXHAUSTED");
}

async function createBooking({ userId, journeyId, passengers }) {
  try {
    return await inTransaction(async client => {
      const journey = await client.query(`
        SELECT train_id FROM train_journeys
        WHERE id = $1 AND status = 'SCHEDULED' FOR UPDATE
      `, [journeyId]);
      if (!journey.rowCount) throw new HttpError(404, "Scheduled journey not found");

      const user = await client.query("SELECT id FROM users WHERE id = $1", [userId]);
      if (!user.rowCount) throw new HttpError(404, "User not found");

      const seatIds = passengers.map(passenger => passenger.seatId);
      const seats = await client.query(`
        SELECT s.id FROM seats s JOIN coaches c ON c.id = s.coach_id
        WHERE c.train_id = $1 AND s.id = ANY($2::integer[])
      `, [journey.rows[0].train_id, seatIds]);
      if (seats.rowCount !== seatIds.length) {
        throw new HttpError(400, "Select distinct seats belonging to the journey train");
      }

      const booking = await insertPendingBooking(client, userId, journeyId, passengers.length * 500);
      for (const passenger of passengers) {
        await client.query(`
          INSERT INTO booking_passengers
            (booking_id, journey_id, seat_id, passenger_name, age, gender,
             seat_assignment_status, hold_expires_at)
          SELECT id, journey_id, $2, $3, $4, $5, 'HELD', booked_at + INTERVAL '10 minutes'
          FROM bookings WHERE id = $1
        `, [booking.id, passenger.seatId, passenger.name, passenger.age, passenger.gender]);
      }
      return { ...booking, passengers };
    });
  } catch (error) {
    if (error.code === "23505" && error.constraint === "uq_active_journey_seat") {
      throw new HttpError(409, "One or more selected seats are unavailable", "SEAT_CONFLICT");
    }
    throw error;
  }
}

async function findBooking(column, value, userId) {
  // The column is selected by the service wrappers, while values are parameterized.
  const result = await pool.query(`
    SELECT b.id, b.user_id, b.journey_id, b.pnr, b.booking_status, b.total_amount, b.booked_at,
           COALESCE(json_agg(json_build_object(
             'passenger_id', bp.id, 'name', bp.passenger_name, 'age', bp.age,
             'gender', bp.gender, 'seat_id', bp.seat_id,
             'seat_assignment_status', bp.seat_assignment_status,
             'hold_expires_at', bp.hold_expires_at
           ) ORDER BY bp.id) FILTER (WHERE bp.id IS NOT NULL), '[]'::json) AS passengers
    FROM bookings b
    LEFT JOIN booking_passengers bp ON bp.booking_id = b.id
    WHERE b.${column} = $1 AND b.user_id = $2
    GROUP BY b.id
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
  const result = await client.query(
    "SELECT booking_status FROM bookings WHERE id = $1 AND user_id = $2 FOR UPDATE", [bookingId, userId]
  );
  if (!result.rowCount) throw new HttpError(404, "Booking not found");
  return result.rows[0].booking_status;
}

async function setBookingStatus(client, bookingId, status) {
  const result = await client.query(`
    UPDATE bookings SET booking_status = $2 WHERE id = $1 RETURNING ${bookingFields}
  `, [bookingId, status]);
  return result.rows[0];
}

async function cancelBooking(bookingId, userId) {
  return inTransaction(async client => {
    const status = await lockBooking(client, bookingId, userId);
    if (status !== "PENDING" && status !== "CONFIRMED") {
      throw new HttpError(409, "Booking cannot be cancelled");
    }

    await client.query(`
      UPDATE booking_passengers
      SET seat_assignment_status = 'RELEASED', hold_expires_at = NULL
      WHERE booking_id = $1
    `, [bookingId]);
    return setBookingStatus(client, bookingId, "CANCELLED");
  });
}

async function confirmBooking(bookingId, userId) {
  return inTransaction(async client => {
    if (await lockBooking(client, bookingId, userId) !== "PENDING") {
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
