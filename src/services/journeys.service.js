
const pool = require("../db/db");

async function getJourneySeats(journeyId, coachId) {
  const query = `
    SELECT
      s.id AS seat_id,
      s.seat_number,
      s.berth_type,
      s.seat_type,
      c.coach_number,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM booking_passengers bp
          JOIN bookings b ON b.id = bp.booking_id
          WHERE bp.journey_id = $1
            AND bp.seat_id = s.id
            AND bp.seat_assignment_status IN ('HELD', 'CONFIRMED')
            AND b.booking_status IN ('PENDING', 'CONFIRMED')
        )
        THEN false
        ELSE true
      END AS is_available
    FROM seats s
    JOIN coaches c ON c.id = s.coach_id
    WHERE c.id = $2
      AND c.train_id = (
        SELECT train_id
        FROM train_journeys
        WHERE id = $1
      )
    ORDER BY c.coach_number, s.id;
  `;

  const result = await pool.query(query, [journeyId, coachId]);
  return result.rows;
}

module.exports = { getJourneySeats };
