const database = "railwayx_portfolio_dev";

const stations = [
  ["INDB", "Indore Junction", "Indore", "Madhya Pradesh"],
  ["DWX", "Dewas Junction", "Dewas", "Madhya Pradesh"],
  ["UJN", "Ujjain Junction", "Ujjain", "Madhya Pradesh"],
  ["BPL", "Bhopal Junction", "Bhopal", "Madhya Pradesh"],
  ["ET", "Itarsi Junction", "Itarsi", "Madhya Pradesh"],
  ["NGP", "Nagpur Junction", "Nagpur", "Maharashtra"],
  ["MMCT", "Mumbai Central", "Mumbai", "Maharashtra"],
  ["ST", "Surat", "Surat", "Gujarat"],
  ["BRC", "Vadodara Junction", "Vadodara", "Gujarat"],
  ["ADI", "Ahmedabad Junction", "Ahmedabad", "Gujarat"],
  ["NDLS", "New Delhi", "New Delhi", "Delhi"],
  ["MTJ", "Mathura Junction", "Mathura", "Uttar Pradesh"],
  ["AGC", "Agra Cantt", "Agra", "Uttar Pradesh"],
  ["KOTA", "Kota Junction", "Kota", "Rajasthan"],
].map(([code, name, city, state]) => ({ code, name, city, state }));

// Offsets are minutes after departure at the origin. Times and train numbers are invented.
const trains = [
  [90101, "Malwa Demo Express", "08:00", [["INDB", 0], ["DWX", 45], ["UJN", 85], ["BPL", 255]]],
  [90102, "Malwa Demo Return", "17:00", [["BPL", 0], ["UJN", 175], ["DWX", 215], ["INDB", 265]]],
  [90103, "Narmada Demo Express", "21:30", [["BPL", 0], ["ET", 100], ["NGP", 370]]],
  [90104, "Narmada Demo Return", "06:45", [["NGP", 0], ["ET", 265], ["BPL", 365]]],
  [90105, "Western Demo Express", "07:15", [["MMCT", 0], ["ST", 195], ["BRC", 295], ["ADI", 390]]],
  [90106, "Western Demo Return", "16:25", [["ADI", 0], ["BRC", 85], ["ST", 180], ["MMCT", 390]]],
  [90107, "Yamuna Demo Express", "09:10", [["NDLS", 0], ["MTJ", 125], ["AGC", 175]]],
  [90108, "Chambal Demo Express", "12:20", [["NDLS", 0], ["MTJ", 130], ["KOTA", 310]]],
].map(([number, name, departure, stops]) => ({ number, name, departure, stops }));

function routeStops() {
  return trains.flatMap(({ number, departure, stops }) => {
    const [hour, minute] = departure.split(":").map(Number);
    const origin = hour * 60 + minute;
    return stops.map(([code, offset], index) => ({
      number, code, sequence: index + 1,
      arrival: index ? origin + offset : null,
      departure: index === stops.length - 1 ? null : origin + offset + (index ? 5 : 0),
    }));
  });
}

async function seedPortfolio(client) {
  const identity = await client.query("SELECT current_database() AS name");
  if (identity.rows[0].name !== database) throw new Error("Portfolio seed requires railwayx_portfolio_dev");

  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(180022)");
    await client.query(`
      INSERT INTO stations (code, name, city, state)
      SELECT code, name, city, state
      FROM jsonb_to_recordset($1::jsonb) AS s(code text, name text, city text, state text)
      ON CONFLICT (code) DO NOTHING
    `, [JSON.stringify(stations)]);
    await client.query(`
      INSERT INTO trains (train_number, name, type, speed)
      SELECT number, name, 'EXPRESS', 105
      FROM jsonb_to_recordset($1::jsonb) AS t(number integer, name text)
      ON CONFLICT (train_number) DO NOTHING
    `, [JSON.stringify(trains)]);

    const catalog = await client.query(`
      SELECT
        NOT EXISTS (SELECT 1 FROM stations WHERE NOT (code = ANY($1::text[])))
        AND NOT EXISTS (
          SELECT 1 FROM trains t
          LEFT JOIN jsonb_to_recordset($2::jsonb) AS expected(number integer, name text)
            ON t.train_number = expected.number AND t.name = expected.name
          WHERE expected.number IS NULL
        ) AS matches
    `, [stations.map(station => station.code), JSON.stringify(trains)]);
    if (!catalog.rows[0].matches) throw new Error("The portfolio database contains a different catalog. Existing data was preserved.");

    await client.query(`
      INSERT INTO train_stations (train_id, station_id, sequence, arrival_time, departure_time, arrival_day, departure_day)
      SELECT t.id, s.id, stop.sequence,
        time '00:00' + (stop.arrival % 1440) * interval '1 minute',
        time '00:00' + (stop.departure % 1440) * interval '1 minute',
        coalesce(stop.arrival / 1440, 0), coalesce(stop.departure / 1440, 0)
      FROM jsonb_to_recordset($1::jsonb) AS stop(number integer, code text, sequence integer, arrival integer, departure integer)
      JOIN trains t ON t.train_number = stop.number
      JOIN stations s ON s.code = stop.code
      ON CONFLICT (train_id, sequence) DO NOTHING
    `, [JSON.stringify(routeStops())]);
    await client.query(`
      INSERT INTO coaches (train_id, coach_number, coach_class, coach_type, capacity)
      SELECT t.id, c.number, c.class, c.type, c.capacity FROM trains t
      CROSS JOIN (VALUES ('S1', 'SL', 'SLEEPER', 24), ('B1', '3A', 'AC', 16), ('A1', '2A', 'AC', 6))
        AS c(number, class, type, capacity)
      ON CONFLICT (train_id, coach_number) DO NOTHING
    `);
    await client.query(`
      INSERT INTO seats (coach_id, seat_number, berth_type, seat_type)
      SELECT c.id, seat.number::text,
        (CASE WHEN c.coach_class = '2A' THEN ARRAY['LOWER','UPPER','SIDE LOWER','SIDE UPPER']
          ELSE ARRAY['LOWER','MIDDLE','UPPER','LOWER','MIDDLE','UPPER','SIDE LOWER','SIDE UPPER']
        END)[(seat.number - 1) % (CASE WHEN c.coach_class = '2A' THEN 4 ELSE 8 END) + 1],
        'BERTH'
      FROM coaches c
      CROSS JOIN LATERAL generate_series(1, c.capacity) AS seat(number)
      ON CONFLICT (coach_id, seat_number) DO NOTHING
    `);

    const { rows: [window] } = await client.query(`
      SELECT (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date::text AS "from",
             ((statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date + 29)::text AS "through"
    `);
    const added = await client.query(`
      INSERT INTO train_journeys (train_id, journey_date, status, rac_capacity)
      SELECT t.id, $1::date + dates.day_index, 'SCHEDULED', 2
      FROM trains t CROSS JOIN generate_series(0, 29) AS dates(day_index)
      ON CONFLICT (train_id, journey_date) DO NOTHING
    `, [window.from]);
    await client.query("COMMIT");
    return { stations: stations.length, trains: trains.length, dates: window, journeysAdded: added.rowCount };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

module.exports = { seedPortfolio };
