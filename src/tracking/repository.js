const pool = require("../db/db");
const { HttpError } = require("../http");

async function getJourney(journeyId) {
  const result = await pool.query(`
    SELECT j.id, j.status, to_char(j.journey_date, 'YYYY-MM-DD') AS journey_date,
           ts.sequence, ts.arrival_day, ts.departure_day, ts.arrival_time::text, ts.departure_time::text,
           s.id AS station_id, s.code, s.name, ts.distance_km, t.reference_number
    FROM train_journeys j
    JOIN trains t ON t.id = j.train_id
    LEFT JOIN train_stations ts ON ts.train_id = j.train_id
    LEFT JOIN stations s ON s.id = ts.station_id
    WHERE j.id = $1 ORDER BY ts.sequence
  `, [journeyId]);
  if (!result.rowCount) throw new HttpError(404, "Journey not found", "JOURNEY_NOT_FOUND");
  const { id, status, journey_date: journeyDate, reference_number: referenceNumber } = result.rows[0];
  return { id, status, journeyDate, referenceNumber, stops: result.rows.filter(row => row.station_id !== null) };
}

async function journeyStatuses(ids) {
  const result = await pool.query("SELECT id, status FROM train_journeys WHERE id = ANY($1::integer[])", [ids]);
  return new Map(result.rows.map(row => [row.id, row.status]));
}

module.exports = { getJourney, journeyStatuses };
