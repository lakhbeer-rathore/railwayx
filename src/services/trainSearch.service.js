
const pool = require("../db/db");
const { cachedTrainSearch } = require("../redis/trainSearchCache");

async function searchTrains(from, to, date) {
  const query = `
    SELECT
      t.id,
      t.train_number,
      t.name,
      t.type,
      t.speed,
      s_from.code AS "from",
      s_to.code AS "to",
      fs.sequence AS from_sequence,
      ts.sequence AS to_sequence,
      fs.departure_time,
      ts.arrival_time,
      fs.departure_day,
      ts.arrival_day,
      j.id AS journey_id,
      to_char(j.journey_date, 'YYYY-MM-DD') AS journey_date,
      j.status
    FROM trains t
    JOIN train_stations fs ON fs.train_id = t.id
    JOIN stations s_from ON s_from.id = fs.station_id
    JOIN train_stations ts ON ts.train_id = t.id
    JOIN stations s_to ON s_to.id = ts.station_id
    JOIN train_journeys j ON j.train_id = t.id
    WHERE t.catalog_visible AND s_from.code = $1
      AND s_to.code = $2
      AND fs.sequence < ts.sequence
      AND j.journey_date = $3
      AND j.status = 'SCHEDULED'
    ORDER BY fs.departure_time NULLS LAST, t.train_number
  `;

  return cachedTrainSearch(from, to, date, async () => (await pool.query(query, [from, to, date])).rows);
}

async function searchTimetable(from, to, date, boardingDate, includeReference) {
  const { rows } = await pool.query(`
    SELECT t.id, t.train_number, t.reference_number, t.name, t.type, t.speed,
      start_station.code AS "from", end_station.code AS "to",
      fs.sequence AS from_sequence, ts.sequence AS to_sequence,
      fs.departure_time, ts.arrival_time, fs.departure_day, ts.arrival_day,
      j.id AS journey_id, to_char(j.journey_date, 'YYYY-MM-DD') AS journey_date, j.status,
      to_char(j.journey_date + coalesce(fs.departure_day, 0), 'YYYY-MM-DD') AS boarding_date,
      to_char(j.journey_date + coalesce(ts.arrival_day, 0), 'YYYY-MM-DD') AS arrival_date,
      (ts.distance_km - fs.distance_km) AS distance_km,
      floor(extract(epoch FROM (ts.arrival_time - fs.departure_time)) / 60 +
        1440 * (coalesce(ts.arrival_day, 0) - coalesce(fs.departure_day, 0)))::integer AS duration_minutes
    FROM stations start_station
    JOIN train_stations fs ON fs.station_id = start_station.id
    JOIN train_stations ts ON ts.train_id = fs.train_id AND ts.sequence > fs.sequence
    JOIN stations end_station ON end_station.id = ts.station_id
    JOIN trains t ON t.id = fs.train_id
    LEFT JOIN train_journeys j ON j.train_id = t.id AND j.status = 'SCHEDULED'
      AND j.journey_date = $3::date - CASE WHEN $4 THEN coalesce(fs.departure_day, 0) ELSE 0 END
    WHERE t.catalog_visible AND start_station.code = $1 AND end_station.code = $2
      AND (j.id IS NOT NULL OR ($5 AND t.reference_number IS NOT NULL))
    ORDER BY (j.id IS NULL), fs.departure_time NULLS LAST, t.train_number
  `, [from, to, date, boardingDate, includeReference]);
  return rows;
}

module.exports = { searchTrains, searchTimetable };
