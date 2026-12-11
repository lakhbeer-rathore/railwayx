const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { readdir, readFile } = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");

module.exports = function migrationCases(pool) {
  test("segment migration preserves legacy allocations and blocks overlap without a complete route", async () => {
    const client = await pool.connect();
    const schema = `migration_fixture_${randomBytes(6).toString("hex")}`;
    const directory = path.join(__dirname, "..", "db", "migrations");

    try {
      await client.query("BEGIN");
      // The suite has verified the dedicated test database. Roll back this temporary schema.
      await client.query(`CREATE SCHEMA ${schema}; SET LOCAL search_path = ${schema}, public`);
      const migrations = (await readdir(directory)).filter(name => /^\d+_.*\.sql$/.test(name)).sort();
      async function apply(name) {
        const sql = await readFile(path.join(directory, name), "utf8");
        // Preserve public as the shared btree_gist extension's schema.
        await client.query(sql.replaceAll("public.", `${schema}.`));
      }

      for (const name of migrations.slice(0, 2)) await apply(name);
      await client.query(`
        INSERT INTO users (name, email, password_hash) VALUES ('Legacy', 'legacy@example.invalid', 'disabled');
        INSERT INTO stations (code, name, city, state)
          VALUES ('LEG1', 'Start', 'City', 'State'), ('LEG2', 'End', 'City', 'State');
        INSERT INTO trains (train_number, name, type)
          VALUES (1, 'Complete Route', 'TEST'), (2, 'Incomplete Route', 'TEST');
        INSERT INTO train_stations (train_id, station_id, sequence) VALUES (1, 1, 10), (1, 2, 40);
        INSERT INTO coaches (train_id, coach_number, coach_class, coach_type, capacity)
          VALUES (1, 'S1', 'SL', 'SLEEPER', 1), (2, 'S1', 'SL', 'SLEEPER', 1);
        INSERT INTO seats (coach_id, seat_number, seat_type) VALUES (1, '1', 'BERTH'), (2, '1', 'BERTH');
        INSERT INTO train_journeys (train_id, journey_date) VALUES (1, '2030-01-01'), (2, '2030-01-01');
        INSERT INTO bookings (user_id, journey_id, pnr, booking_status, total_amount)
          VALUES (1, 1, 'LEGACY01', 'CONFIRMED', 500), (1, 1, 'LEGACY02', 'CANCELLED', 500),
                 (1, 2, 'LEGACY03', 'CONFIRMED', 500);
        INSERT INTO booking_passengers
          (booking_id, journey_id, seat_id, passenger_name, age, seat_assignment_status)
          VALUES (1, 1, 1, 'Confirmed', 30, 'CONFIRMED'), (2, 1, 1, 'Cancelled', 31, 'RELEASED'),
                 (3, 2, 2, 'Fallback', 32, 'CONFIRMED');
      `);
      for (const name of migrations.slice(2)) await apply(name);
      const result = await client.query(`
        SELECT b.pnr, b.booking_status, bp.passenger_name, bp.seat_assignment_status,
          b.travel_segment::text AS segment, b.travel_segment = bp.travel_segment AS matching
        FROM bookings b JOIN booking_passengers bp ON bp.booking_id = b.id ORDER BY b.id
      `);
      assert.deepEqual(result.rows.map(row => Object.values(row)), [
        ["LEGACY01", "CONFIRMED", "Confirmed", "CONFIRMED", "[10,40)", true],
        ["LEGACY02", "CANCELLED", "Cancelled", "RELEASED", "[10,40)", true],
        ["LEGACY03", "CONFIRMED", "Fallback", "CONFIRMED", "(,)", true],
      ]);

      await client.query(`
        INSERT INTO bookings (user_id, journey_id, pnr, total_amount, travel_segment)
        VALUES (1, 2, 'NEWLEGACY', 500, '[10,20)')
      `);
      await assert.rejects(client.query(`
        INSERT INTO booking_passengers
          (booking_id, journey_id, seat_id, passenger_name, age, travel_segment, seat_assignment_status)
        VALUES (4, 2, 2, 'Overlapping', 30, '[10,20)', 'CONFIRMED')
      `), { code: "23P01", constraint: "ex_active_journey_seat_segment" });
    } finally {
      try {
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  });
};
