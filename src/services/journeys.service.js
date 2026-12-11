const pool = require("../db/db");
const { HttpError } = require("../http");

async function getJourneySeats(journeyId, coachId, coachClass = null) {
  const result = await pool.query(`
    SELECT s.id AS seat_id, s.seat_number, s.berth_type, s.seat_type,
           c.id AS coach_id, c.coach_number, c.coach_class,
           NOT EXISTS (
             SELECT 1 FROM booking_passengers bp
             WHERE bp.journey_id = j.id AND bp.seat_id = s.id
               AND bp.seat_assignment_status IN ('HELD', 'CONFIRMED')
           ) AS is_available
    FROM train_journeys j
    JOIN coaches c ON c.train_id = j.train_id
    LEFT JOIN seats s ON s.coach_id = c.id
    WHERE j.id = $1 AND j.status = 'SCHEDULED'
      AND (($2::integer IS NOT NULL AND c.id = $2)
        OR ($3::text IS NOT NULL AND upper(c.coach_class) = $3))
    ORDER BY c.coach_number, s.id
  `, [journeyId, coachId, coachClass]);

  if (!result.rowCount) throw new HttpError(404, "Scheduled journey or matching coach not found");
  return result.rows.filter(seat => seat.seat_id !== null);
}

module.exports = { getJourneySeats };
