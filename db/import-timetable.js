const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { parse } = require("csv-parse");
const { headers, normalizeRecord, reconstruct } = require("./timetable-csv");

function fingerprint(file) {
  const hash = createHash("sha256");
  return new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on("data", chunk => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

async function stageCsv(client, file, summary) {
  const parser = parse({ bom: true, info: true, skip_empty_lines: true, relax_column_count: true, max_record_size: 65536 });
  const source = fs.createReadStream(file);
  source.on("error", error => parser.destroy(error));
  source.pipe(parser);
  const trainNumbers = new Set();
  const stationCodes = new Set();
  let batch = [];
  let headerRead = false;
  async function flush() {
    if (!batch.length) return;
    await client.query(`
      INSERT INTO raw_timetable (number, line, data, reason)
      SELECT number, line, data, reason
      FROM jsonb_to_recordset($1::jsonb) AS x(number text, line integer, data jsonb, reason text)
    `, [JSON.stringify(batch)]);
    batch = [];
  }
  try {
    for await (const { record, info } of parser) {
      if (!headerRead) {
        if (JSON.stringify(record.map(item => item.trim().toLowerCase())) !== JSON.stringify(headers)) {
          throw new Error("CSV header does not match the 2017 timetable resource");
        }
        headerRead = true;
        continue;
      }
      summary.totalRecords++;
      headers.forEach((name, index) => {
        if (!record[index]?.trim()) summary.missingFields[name] = (summary.missingFields[name] || 0) + 1;
      });
      const normalized = normalizeRecord(record);
      if (normalized.number) trainNumbers.add(normalized.number);
      const station = record[3]?.trim().toUpperCase();
      if (/^[A-Z0-9]{1,10}$/.test(station || "")) stationCodes.add(station);
      if (normalized.reason) {
        summary.invalidRows[normalized.reason] = (summary.invalidRows[normalized.reason] || 0) + 1;
        summary.rejectedLines.push({ line: info.lines, reason: normalized.reason });
      }
      batch.push({ number: normalized.number, line: info.lines, data: normalized.row ?? null, reason: normalized.reason ?? null });
      if (batch.length === 1000) await flush();
    }
    if (!headerRead || !summary.totalRecords) throw new Error("Timetable CSV contains no data");
    await flush();
  } finally {
    source.destroy();
    parser.destroy();
  }
  summary.distinctTrainNumbers = trainNumbers.size;
  summary.distinctStationCodes = stationCodes.size;
}

async function stageRoutes(client, summary) {
  await client.query(`
    CREATE TEMP TABLE deduplicated ON COMMIT DROP AS
    SELECT DISTINCT ON (number, data) number, data FROM raw_timetable WHERE reason IS NULL
    ORDER BY number, data;
    CREATE INDEX ON deduplicated (number);
    CREATE TEMP TABLE accepted_routes (number text, name text, stops jsonb) ON COMMIT DROP;
  `);
  const { rows: [audit] } = await client.query(`
    SELECT (SELECT count(*)::int FROM raw_timetable WHERE reason IS NULL) -
           (SELECT count(*)::int FROM deduplicated) AS duplicates,
           (SELECT count(*)::int FROM (
             SELECT data->>'station' FROM deduplicated GROUP BY 1
             HAVING count(DISTINCT upper(data->>'stationName')) > 1
           ) names) AS station_name_variants
  `);
  summary.duplicateRecords = audit.duplicates;
  summary.inconsistentStationCodes = audit.station_name_variants;

  let cursor = "";
  for (;;) {
    const { rows } = await client.query(`
      WITH batch AS (
        SELECT number, bool_or(reason IS NOT NULL) AS malformed
        FROM raw_timetable WHERE number > $1 GROUP BY number ORDER BY number LIMIT 64
      )
      SELECT b.number, b.malformed,
        coalesce(jsonb_agg(d.data ORDER BY (d.data->>'seq')::integer) FILTER (WHERE d.data IS NOT NULL), '[]') AS stops
      FROM batch b LEFT JOIN deduplicated d USING (number)
      GROUP BY b.number, b.malformed ORDER BY b.number
    `, [cursor]);
    if (!rows.length) break;
    const accepted = [];
    for (const { number, malformed, stops } of rows) {
      const route = stops.length ? reconstruct(stops) : { reasons: [] };
      const reasons = [...(route.reasons || []), ...(malformed ? ["malformed_route_member"] : [])];
      if (reasons.length) {
        summary.rejectedRoutes.push({ train: number, uniqueStops: stops.length, reasons });
        for (const reason of reasons) summary.routeIssues[reason] = (summary.routeIssues[reason] || 0) + 1;
      } else {
        accepted.push({ number, name: stops[0].name, stops: route.stops });
        summary.importedTrains++;
        summary.importedStops += stops.length;
        if (route.overnight) summary.overnightRoutes++;
      }
    }
    if (accepted.length) await client.query(`
      INSERT INTO accepted_routes SELECT number, name, stops
      FROM jsonb_to_recordset($1::jsonb) AS r(number text, name text, stops jsonb)
    `, [JSON.stringify(accepted)]);
    cursor = rows.at(-1).number;
  }
}

async function insertCatalog(client) {
  await client.query(`
    CREATE TEMP TABLE accepted_stops ON COMMIT DROP AS
    SELECT r.number, stop.* FROM accepted_routes r
    CROSS JOIN LATERAL jsonb_to_recordset(r.stops) AS stop(
      seq integer, station text, "stationName" text, arrival time, departure time,
      "arrivalDay" integer, "departureDay" integer, distance integer
    );
    WITH counts AS (
      SELECT station, "stationName", count(*) AS frequency FROM accepted_stops GROUP BY 1,2
    )
    INSERT INTO stations (code, name, city, state)
    SELECT DISTINCT ON (station) station, "stationName", '', ''
    FROM counts ORDER BY station, frequency DESC, "stationName" COLLATE "C";
    INSERT INTO trains (train_number, reference_number, name, type, running_days)
    SELECT CASE WHEN count(*) OVER (PARTITION BY number::integer) = 1 THEN number::integer
      ELSE (100000000 + row_number() OVER (ORDER BY number))::integer END, number, name, 'REFERENCE', ARRAY[]::integer[]
    FROM accepted_routes;
    INSERT INTO train_stations (train_id, station_id, sequence, arrival_time, departure_time, arrival_day, departure_day, distance_km)
    SELECT t.id, s.id, a.seq, a.arrival, a.departure, a."arrivalDay", a."departureDay", a.distance
    FROM accepted_stops a JOIN trains t ON t.reference_number = a.number JOIN stations s ON s.code = a.station;
  `);
  const { rows: [{ count }] } = await client.query("SELECT count(*)::int AS count FROM stations");
  return count;
}

async function importTimetable(client, file) {
  const started = performance.now();
  const checksum = await fingerprint(file);
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(180023)");
    const previous = (await client.query("SELECT checksum, summary FROM railwayx_reference_import")).rows[0];
    if (previous && previous.checksum !== checksum) {
      throw new Error("A different timetable is already imported. Use a separate database for another snapshot.");
    }
    if (previous) {
      await client.query("COMMIT");
      return { ...previous.summary, alreadyImported: true };
    }
    const { rows: [{ occupied }] } = await client.query(
      "SELECT EXISTS(SELECT 1 FROM trains) OR EXISTS(SELECT 1 FROM stations) AS occupied"
    );
    if (occupied) throw new Error("Timetable import requires a dedicated database with an empty catalog");
    await client.query("CREATE TEMP TABLE raw_timetable(number text, line integer, data jsonb, reason text) ON COMMIT DROP");
    const summary = { checksum, totalRecords: 0, missingFields: {}, invalidRows: {}, routeIssues: {},
      rejectedLines: [], rejectedRoutes: [], importedTrains: 0, importedStops: 0, overnightRoutes: 0 };
    await stageCsv(client, file, summary);
    await client.query("CREATE INDEX ON raw_timetable(number)");
    await stageRoutes(client, summary);
    if (await fingerprint(file) !== checksum) throw new Error("CSV changed during import. Retry with a stable copy.");
    if (!summary.importedTrains) throw new Error("The CSV did not contain any valid routes");
    summary.importedStations = await insertCatalog(client);
    summary.rejectedRecords = summary.totalRecords - summary.importedStops - summary.duplicateRecords;
    summary.elapsedMs = Math.round(performance.now() - started);
    summary.rssMiB = Math.round(process.memoryUsage().rss / 1048576);
    await client.query("INSERT INTO railwayx_reference_import (checksum, summary) VALUES ($1, $2)", [checksum, summary]);
    await client.query("COMMIT");
    return summary;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

module.exports = { importTimetable };
