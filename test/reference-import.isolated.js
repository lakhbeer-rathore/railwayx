const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { Client } = require("pg");
const { isolatedConfig } = require("../db/setup");
const { importTimetable } = require("../db/import-timetable");
const { provisionReference } = require("../db/reference-inventory");

test("import handles leading zeros, duplicates, quarantine and parallel provisioning", { timeout: 30000 }, async t => {
  const config = isolatedConfig("test");
  assert.match(config.database, /^railwayx_reference_[a-z0-9]+_test$/,
    "Choose a dedicated railwayx_reference_<id>_test database and migrate it first");
  const client = new Client(config);
  const worker = new Client(config);
  t.after(async () => Promise.all([client.end(), worker.end()]));
  await Promise.all([client.connect(), worker.connect()]);
  const csv = path.join(await fs.mkdtemp(path.join(os.tmpdir(), "railwayx-reference-")), "fixture.csv");
  const first = "00107,Demo,1,SWV,Sawantwadi,00:00:00,23:30:00,0,SWV,Sawantwadi,MAO,Madgaon";
  const rows = [
    "Train No,Train Name,SEQ,Station Code,Station Name,Arrival time,Departure Time,Distance,Source Station,Source Station Name,Destination Station,Destination Station Name",
    first, first,
    "00107,Demo,2,MAO,Madgaon,00:30:00,00:00:00,80,SWV,Sawantwadi,MAO,Madgaon",
    "00999,Invalid,1,GOA,Test station,99:00:00,10:00:00,0,GOA,Test station,MAO,Madgaon",
  ];
  await fs.writeFile(csv, rows.join("\n") + "\n");
  const result = await importTimetable(client, csv);
  assert.equal(result.importedTrains, 1);
  assert.equal(result.importedStops, 2);
  assert.equal(result.duplicateRecords, 1);
  assert.equal(result.rejectedRecords, 1);
  assert.equal(result.routeIssues.malformed_route_member, 1);
  assert.equal((await importTimetable(client, csv)).alreadyImported, true);
  const stored = await client.query("SELECT reference_number, train_number, running_days FROM trains");
  assert.deepEqual(stored.rows, [{ reference_number: "00107", train_number: 107, running_days: [] }]);

  process.env.REFERENCE_BOOKABLE_TRAINS = "00107";
  const parallel = await Promise.all([provisionReference(client), provisionReference(worker)]);
  assert.equal(parallel.reduce((sum, report) => sum + report.journeysAdded, 0), 30);
  const counts = await client.query(`
    SELECT (SELECT count(*)::int FROM coaches) AS coaches,
      (SELECT count(*)::int FROM seats) AS seats,
      (SELECT count(*)::int FROM train_journeys) AS journeys
  `);
  assert.deepEqual(counts.rows[0], { coaches: 5, seats: 108, journeys: 30 });
  await fs.appendFile(csv, "\n");
  await assert.rejects(importTimetable(client, csv), /different timetable/);
});
