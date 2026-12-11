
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
    WHERE s_from.code = $1
      AND s_to.code = $2
      AND fs.sequence < ts.sequence
      AND j.journey_date = $3
      AND j.status = 'SCHEDULED'
    ORDER BY fs.departure_time NULLS LAST, t.train_number
  `;

  return cachedTrainSearch(from, to, date, async () => (await pool.query(query, [from, to, date])).rows);
}

module.exports = { searchTrains };
