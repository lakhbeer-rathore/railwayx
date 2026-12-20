const { provisionReference } = require("./reference-inventory");

// Exact identifiers from the validated 2017 catalog. Keep the full route for each.


async function curate(client) {
  const selected = process.env.REFERENCE_BOOKABLE_TRAINS;
  const referenceNumbers = selected
    ? [...new Set(selected.split(',').map(number => number.trim()).filter(Boolean))]
    : (await client.query(`SELECT reference_number FROM trains
      WHERE catalog_visible AND reference_number IS NOT NULL ORDER BY id LIMIT 61`)).rows
      .map(row => row.reference_number);
  if (!referenceNumbers.length || referenceNumbers.length > 60) {
    throw new Error("Set REFERENCE_BOOKABLE_TRAINS to a local selection of at most 60 imported train numbers");
  }
  const available = (await client.query(
    "SELECT reference_number FROM trains WHERE reference_number=ANY($1)", [referenceNumbers])).rows;
  if (available.length !== referenceNumbers.length) throw new Error("The historical snapshot is missing a curated train");
  const inventory = await provisionReference(client, referenceNumbers);
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(180026)");
    await client.query(`UPDATE trains SET catalog_visible=coalesce(reference_number=ANY($1),false)
      WHERE catalog_visible IS DISTINCT FROM coalesce(reference_number=ANY($1),false)`, [referenceNumbers]);
    await client.query(`
      WITH visible_stations AS (SELECT DISTINCT ts.station_id FROM train_stations ts JOIN trains t
                                  ON t.id=ts.train_id WHERE t.catalog_visible)
      UPDATE stations s SET catalog_visible=(v.id IS NOT NULL)
      FROM (SELECT s.id AS station, v.station_id AS id FROM stations s
            LEFT JOIN visible_stations v ON v.station_id=s.id) v
      WHERE v.station=s.id AND s.catalog_visible IS DISTINCT FROM (v.id IS NOT NULL)
    `);
    const { rows: [summary] } = await client.query(`
      SELECT (SELECT count(*)::int FROM trains WHERE catalog_visible) AS trains,
             (SELECT count(*)::int FROM stations WHERE catalog_visible) AS stations
    `);
    await client.query("COMMIT");
    return { ...summary, journeysAdded: inventory.journeysAdded };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
module.exports = { curate };
