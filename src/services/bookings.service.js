
const pool = require("../db/db");
const { randomUUID } = require("crypto");

async function createBooking({ userId, journeyId, passengers }) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Verify the user and journey exist and the journey is bookable.
    const journeyResult = await client.query(
      `SELECT id
       FROM train_journeys
       WHERE id = $1 AND status = 'SCHEDULED'
       FOR UPDATE`,
      [journeyId]
    );

    if (journeyResult.rowCount === 0) {
      throw Object.assign(new Error("Scheduled journey not found"), {
        statusCode: 404,
      });
    }

    const userResult = await client.query(
      "SELECT id FROM users WHERE id = $1",
      [userId]
    );

    if (userResult.rowCount === 0) {
      throw Object.assign(new Error("User not found"), {
        statusCode: 404,
      });
    }

    // Validate every requested seat belongs to this journey's train.
    for (const passenger of passengers) {
      if (passenger.seatId == null) continue;

      const seatResult = await client.query(
        `SELECT s.id
         FROM seats s
         JOIN coaches c ON c.id = s.coach_id
         JOIN train_journeys j ON j.train_id = c.train_id
         WHERE s.id = $1 AND j.id = $2`,
        [passenger.seatId, journeyId]
      );

      if (seatResult.rowCount === 0) {
        throw Object.assign(
          new Error(`Seat ${passenger.seatId} does not belong to this journey`),
          { statusCode: 400 }
        );
      }
    }

    const pnr = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();

    // Example pricing for the MVP: ₹500 per passenger.
    const totalAmount = passengers.length * 500;

    const bookingResult = await client.query(
      `INSERT INTO bookings
         (user_id, journey_id, pnr, booking_status, total_amount)
       VALUES ($1, $2, $3, 'PENDING', $4)
       RETURNING id, user_id, journey_id, pnr, booking_status,
                 total_amount, booked_at`,
      [userId, journeyId, pnr, totalAmount]
    );

    const booking = bookingResult.rows[0];

    for (const passenger of passengers) {
      await client.query(
        `INSERT INTO booking_passengers
     (booking_id, journey_id, seat_id, passenger_name, age,
      gender, seat_assignment_status, hold_expires_at)
   VALUES ($1, $2, $3, $4, $5, $6, $7,
           CASE WHEN $3 IS NOT NULL
                THEN NOW() + INTERVAL '10 minutes'
                ELSE NULL
           END)`,
        [
          booking.id,
          journeyId,
          passenger.seatId ?? null,
          passenger.name,
          passenger.age,
          passenger.gender ?? null,
          passenger.seatId == null ? "RELEASED" : "HELD",
        ]
      );
    }

    await client.query("COMMIT");

    return {
      ...booking,
      passengers,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}


async function getBookingById(bookingId) {
  const result = await pool.query(
    `SELECT
       b.id,
       b.user_id,
       b.journey_id,
       b.pnr,
       b.booking_status,
       b.total_amount,
       b.booked_at,
       COALESCE(
         json_agg(
           json_build_object(
             'passenger_id', bp.id,
             'name', bp.passenger_name,
             'age', bp.age,
             'gender', bp.gender,
             'seat_id', bp.seat_id,
             'seat_assignment_status', bp.seat_assignment_status
           )
         ) FILTER (WHERE bp.id IS NOT NULL),
         '[]'::json
       ) AS passengers
     FROM bookings b
     LEFT JOIN booking_passengers bp
       ON bp.booking_id = b.id
     WHERE b.id = $1
     GROUP BY b.id`,
    [bookingId]
  );

  return result.rows[0] || null;
}


async function getBookingByPNR(pnr) {
  const result = await pool.query(
    `SELECT
       b.id,
       b.user_id,
       b.journey_id,
       b.pnr,
       b.booking_status,
       b.total_amount,
       b.booked_at,
       COALESCE(
         json_agg(
           json_build_object(
             'passenger_id', bp.id,
             'name', bp.passenger_name,
             'age', bp.age,
             'gender', bp.gender,
             'seat_id', bp.seat_id,
             'seat_assignment_status', bp.seat_assignment_status
           )
         ) FILTER (WHERE bp.id IS NOT NULL),
         '[]'::json
       ) AS passengers
     FROM bookings b
     LEFT JOIN booking_passengers bp
       ON bp.booking_id = b.id
     WHERE b.pnr = $1
     GROUP BY b.id`,
    [pnr]
  );

  return result.rows[0] || null;
}

async function cancelBooking(bookingId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Find and lock the booking.
    const bookingResult = await client.query(
      `SELECT id, booking_status
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [bookingId]
    );

    if (bookingResult.rowCount === 0) {
      throw Object.assign(new Error("Booking not found"), {
        statusCode: 404,
      });
    }

    const booking = bookingResult.rows[0];

    // Only pending or confirmed bookings can be cancelled.
    if (!["PENDING", "CONFIRMED"].includes(booking.booking_status)) {
      throw Object.assign(
        new Error("Booking cannot be cancelled"),
        { statusCode: 409 }
      );
    }

    // Release the seats assigned to this booking.
    await client.query(
      `UPDATE booking_passengers
       SET seat_assignment_status = 'RELEASED'
       WHERE booking_id = $1
         AND seat_assignment_status IN ('HELD', 'CONFIRMED')`,
      [bookingId]
    );

    // Mark the booking as cancelled.
    const result = await client.query(
      `UPDATE bookings
       SET booking_status = 'CANCELLED'
       WHERE id = $1
       RETURNING id, user_id, journey_id, pnr,
                 booking_status, total_amount, booked_at`,
      [bookingId]
    );

    await client.query("COMMIT");

    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function confirmBooking(bookingId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const bookingResult = await client.query(
      `SELECT id, booking_status
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [bookingId]
    );

    if (bookingResult.rowCount === 0) {
      throw Object.assign(new Error("Booking not found"), {
        statusCode: 404,
      });
    }

    const booking = bookingResult.rows[0];

    if (booking.booking_status !== "PENDING") {
      throw Object.assign(
        new Error("Only pending bookings can be confirmed"),
        { statusCode: 409 }
      );
    }

    const seatsResult = await client.query(
      `SELECT id, seat_assignment_status
       FROM booking_passengers
       WHERE booking_id = $1
         AND seat_id IS NOT NULL
       FOR UPDATE`,
      [bookingId]
    );

    if (
      seatsResult.rowCount === 0 ||
      seatsResult.rows.some(
        (seat) => seat.seat_assignment_status !== "HELD"
      )
    ) {
      throw Object.assign(
        new Error("Booking has no valid held seat assignments"),
        { statusCode: 409 }
      );
    }

    await client.query(
      `UPDATE booking_passengers
       SET seat_assignment_status = 'CONFIRMED'
       WHERE booking_id = $1
         AND seat_assignment_status = 'HELD'`,
      [bookingId]
    );

    const result = await client.query(
      `UPDATE bookings
       SET booking_status = 'CONFIRMED'
       WHERE id = $1
       RETURNING id, user_id, journey_id, pnr,
                 booking_status, total_amount, booked_at`,
      [bookingId]
    );

    await client.query("COMMIT");

    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}


module.exports = {
  createBooking, getBookingById, getBookingByPNR, cancelBooking, confirmBooking






















};
