const { HttpError } = require("../http");

function stationCode(value) {
  if (typeof value !== "string" || !/^[a-z0-9]{1,10}$/i.test(value.trim())) return null;
  return value.trim().toUpperCase();
}

function parseSegment(from, to) {
  if (from === undefined && to === undefined) return null;
  const source = stationCode(from);
  const destination = stationCode(to);
  if (!source || !destination || source === destination) {
    throw new HttpError(400, "Supply two different station codes as from and to");
  }
  return { from: source, to: destination };
}

async function resolveSegment(db, trainId, segment) {
  const result = await db.query(`
    SELECT s.code, ts.sequence
    FROM train_stations ts JOIN stations s ON s.id = ts.station_id
    WHERE ts.train_id = $1 AND ($2::text[] IS NULL OR s.code = ANY($2))
    ORDER BY ts.sequence
  `, [trainId, segment ? [segment.from, segment.to] : null]);
  const first = result.rows[0];
  const last = result.rows.at(-1);
  if (result.rowCount < 2 || (segment && first.code !== segment.from)) {
    throw new HttpError(400, "Stations must be on the journey route in travel order", "INVALID_SEGMENT");
  }
  return { from: first.code, to: last.code, from_sequence: first.sequence, to_sequence: last.sequence };
}

module.exports = { stationCode, parseSegment, resolveSegment };
