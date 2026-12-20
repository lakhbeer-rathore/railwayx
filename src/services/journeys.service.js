const pool = require("../db/db");
const { HttpError } = require("../http");
const { resolveSegment } = require("./segments.service");
const { farePerPassengerPaise } = require("./fare");
const visibleJourney = `SELECT j.train_id FROM train_journeys j JOIN trains t ON t.id=j.train_id
  WHERE j.id=$1 AND j.status='SCHEDULED' AND t.catalog_visible`;

async function getJourneySeats(journeyId, coachId, coachClass, requestedSegment) {
  const journey = await pool.query(visibleJourney, [journeyId]);
  if (!journey.rowCount) throw new HttpError(404, "Scheduled journey not found");
  const segment = await resolveSegment(pool, journey.rows[0].train_id, requestedSegment);
  const result = await pool.query(`
    SELECT s.id AS seat_id, s.seat_number, s.berth_type, s.seat_type,
           c.id AS coach_id, c.coach_number, c.coach_class,
           NOT EXISTS (
             SELECT 1 FROM booking_passengers bp
             WHERE bp.journey_id = j.id AND bp.seat_id = s.id
               AND bp.seat_assignment_status IN ('HELD', 'CONFIRMED')
               AND bp.travel_segment && int4range($4, $5, '[)')
           ) AS is_available
    FROM train_journeys j
    JOIN coaches c ON c.train_id = j.train_id
    LEFT JOIN seats s ON s.coach_id = c.id
    WHERE j.id = $1 AND j.status = 'SCHEDULED'
      AND (($2::integer IS NOT NULL AND c.id = $2)
        OR ($3::text IS NOT NULL AND upper(c.coach_class) = $3))
    ORDER BY c.coach_number, s.id
  `, [journeyId, coachId, coachClass, segment.from_sequence, segment.to_sequence]);

  if (!result.rowCount) throw new HttpError(404, "Scheduled journey or matching coach not found");
  return { segment, seats: result.rows.filter(seat => seat.seat_id !== null) };
}

async function getClassAvailability(journeyId, requestedSegment) {
  const journey = await pool.query(visibleJourney, [journeyId]);
  if (!journey.rowCount) throw new HttpError(404, "Scheduled journey not found");
  const segment = await resolveSegment(pool, journey.rows[0].train_id, requestedSegment);
  const { rows: [result] } = await pool.query(`
    WITH classes AS (
      SELECT c.coach_class AS "coachClass", count(s.id)::integer AS total,
        count(s.id) FILTER (WHERE NOT EXISTS (
          SELECT 1 FROM booking_passengers p WHERE p.journey_id = $1 AND p.seat_id = s.id
            AND p.seat_assignment_status IN ('HELD', 'CONFIRMED')
            AND p.travel_segment && int4range($2, $3, '[)')
        ))::integer AS available
      FROM train_journeys j JOIN coaches c ON j.train_id = c.train_id
      LEFT JOIN seats s ON c.id = s.coach_id
      WHERE j.id = $1 GROUP BY c.coach_class
    )
    SELECT coalesce((SELECT json_agg(classes ORDER BY classes."coachClass") FROM classes), '[]') AS classes,
      j.rac_capacity AS "racCapacity",
      j.rac_capacity - count(p.id) FILTER (WHERE p.seat_assignment_status = 'RAC')::integer AS "racAvailable",
      count(p.id) FILTER (WHERE p.seat_assignment_status = 'WAITLISTED')::integer AS waitlisted
    FROM train_journeys j LEFT JOIN booking_passengers p
      ON p.journey_id = j.id AND p.seat_assignment_status IN ('RAC','WAITLISTED')
    WHERE j.id = $1 AND j.status = 'SCHEDULED' GROUP BY j.id
  `, [journeyId, segment.from_sequence, segment.to_sequence]);
  if (!result) throw new HttpError(404, "Scheduled journey not found");
  const { classes, ...queue } = result;
  return { segment, classes, queue, farePerPassengerPaise };
}

module.exports = { getJourneySeats, getClassAvailability };
