const pool = require("../db/db");

async function getAllTrains(limit, offset) {
  const result = await pool.query(
    `SELECT id, train_number, reference_number, name, type, speed,
       CASE WHEN reference_number IS NULL THEN running_days ELSE ARRAY[]::integer[] END AS running_days
     FROM trains WHERE catalog_visible
     ORDER BY train_number LIMIT $1 OFFSET $2`,
    [limit, offset]
  );

  return result.rows;
}

async function getTrainById(id) {
  const result = await pool.query(
    `SELECT id, train_number, reference_number, name, type, speed,
       CASE WHEN reference_number IS NULL THEN running_days ELSE ARRAY[]::integer[] END AS running_days
     FROM trains
     WHERE id = $1 AND catalog_visible`,
    [id]
  );

  return result.rows[0] || null;
}

async function getRoute(id) {
  const train = await getTrainById(id);
  if (!train) return null;
  const { rows: stops } = await pool.query(`
    SELECT s.code, s.name, ts.sequence, ts.arrival_time, ts.departure_time,
      ts.arrival_day, ts.departure_day, ts.distance_km
    FROM train_stations ts JOIN stations s ON s.id = ts.station_id
    WHERE ts.train_id = $1 ORDER BY ts.sequence
  `, [id]);
  return { train, stops };
}

module.exports = { getAllTrains, getTrainById, getRoute };
