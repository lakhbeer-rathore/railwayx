const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { test } = require("node:test");
const { seed } = require("../db/seed");
const { expireHolds } = require("../src/services/holds.service");

module.exports = function concurrencyCases({ request, jsonRequest, pool, passenger }) {
  async function inventory() {
    const client = await pool.connect();
    try { return await seed(client); }
    finally { client.release(); }
  }

  async function gate(sql, id, run) {
    const client = await pool.connect();
    const tasks = [];
    try {
      await client.query("BEGIN");
      const { rows: [{ pid }] } = await client.query("SELECT pg_backend_pid() AS pid");
      await client.query(sql, [id]);
      const enqueue = work => {
        const result = work().then(value => ({ value }), error => ({ error }));
        tasks.push(result);
        return result;
      };
      const blocked = async count => {
        const deadline = performance.now() + 3500;
        do {
          const { rows: [row] } = await pool.query(`
            WITH RECURSIVE blocked(pid) AS (
              SELECT $1::integer
              UNION
              SELECT a.pid FROM pg_stat_activity a JOIN blocked b
              ON b.pid = ANY(pg_blocking_pids(a.pid))
              WHERE a.datname = current_database() AND a.wait_event_type = 'Lock'
            )
            SELECT count(*)::integer - 1 AS count FROM blocked
          `, [pid]);
          if (row.count >= count) return;
          await delay(20);
        } while (performance.now() < deadline);
        assert.fail("Expected reservation transactions to wait on the PostgreSQL gate");
      };
      await run(enqueue, blocked);
    } finally {
      await client.query("ROLLBACK").finally(() => client.release());
      await Promise.all(tasks);
    }
    return Promise.all(tasks);
  }

  const journeyGate = "SELECT id FROM train_journeys WHERE id = $1 FOR UPDATE";
  const bookingGate = "SELECT id FROM bookings WHERE id = $1 FOR UPDATE";
  const book = (f, seats, status, extra = {}) => request("/bookings", status,
    jsonRequest({ journeyId: f.journeys[0], passengers: seats.map(id => passenger(id)), ...extra }));
  const patch = (id, action, status) => request(`/bookings/${id}/${action}`, status, { method: "PATCH" });

  async function assignments(journey) {
    return (await pool.query(`
      SELECT b.id, b.booking_status, bp.seat_id, bp.travel_segment::text,
             bp.seat_assignment_status, bp.rac_slot
      FROM bookings b JOIN booking_passengers bp ON bp.booking_id=b.id
      WHERE b.journey_id=$1 ORDER BY bp.id
    `, [journey])).rows;
  }

  test("six blocked seat claims commit exactly one booking and leave no losing passengers", async () => {
    const f = await inventory();
    const results = await gate(journeyGate, f.journeys[0], async (enqueue, blocked) => {
      for (let index = 0; index < 6; index++) enqueue(() => book(f, [f.seats[0]], 201));
      await blocked(6);
    });
    assert.equal(results.filter(result => result.value).length, 1);
    for (const { error } of results.filter(result => result.error)) assert.equal(error.actual, 409);
    const rows = await assignments(f.journeys[0]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].seat_assignment_status, "HELD");
    assert.equal((await pool.query("SELECT count(*)::int FROM bookings WHERE journey_id=$1", [f.journeys[0]])).rows[0].count, 1);
  });

  test("blocking adjacent claims together still preserves both non-overlapping ranges", async () => {
    const f = await inventory();
    const claims = await gate(journeyGate, f.journeys[0], async (enqueue, blocked) => {
      enqueue(() => book(f, [f.acSeat], 201, { from: f.from, to: f.via }));
      enqueue(() => book(f, [f.acSeat], 201, { from: f.via, to: f.to }));
      await blocked(2);
    });
    assert.ok(claims.every(result => !result.error));
    const rows = await assignments(f.journeys[0]);
    assert.deepEqual(rows.map(row => row.travel_segment).sort(), ["[1,2)", "[2,3)"]);
    assert.ok(rows.every(row => row.seat_id === f.acSeat && row.seat_assignment_status === "HELD"));
  });

  test("cancellation promotes the existing RAC and FIFO waiter before a competing group can book", async () => {
    const f = await inventory();
    const { data: held } = await book(f, [f.acSeat], 201);
    const { data: rac } = await book(f, [f.acSeat], 201, { allowWaitlist: true });
    await book(f, [f.acSeat], 201, { allowWaitlist: true });
    const { data: oldest } = await book(f, [f.acSeat], 201, { allowWaitlist: true });
    const { data: later } = await book(f, [f.acSeat], 201, { allowWaitlist: true });
    const results = await gate(journeyGate, f.journeys[0], async (enqueue, blocked) => {
      enqueue(() => patch(held.id, "cancel", 200));
      await blocked(1);
      enqueue(() => book(f, [f.seats[0], f.acSeat], 409));
      await blocked(2);
    });
    assert.ok(results.every(result => !result.error));
    assert.equal(results[1].value.code, "SEAT_CONFLICT");
    const rows = await assignments(f.journeys[0]);
    assert.equal(rows.length, 5);
    assert.equal(rows.find(row => row.id === held.id).booking_status, "CANCELLED");
    assert.equal(rows.find(row => row.id === rac.id).seat_id, f.acSeat);
    assert.equal(rows.find(row => row.id === rac.id).booking_status, "CONFIRMED");
    assert.equal(rows.find(row => row.id === oldest.id).booking_status, "RAC");
    assert.equal(rows.find(row => row.id === later.id).booking_status, "WAITLISTED");
    assert.equal((await pool.query("SELECT count(*)::int FROM bookings WHERE journey_id=$1", [f.journeys[0]])).rows[0].count, 5);
  });

  test("one expiry worker owns the journey while another skips it and confirmation waits", async () => {
    const f = await inventory();
    const { data: held } = await book(f, [f.acSeat], 201);
    const { data: queued } = await book(f, [f.acSeat], 201, { allowWaitlist: true });
    await pool.query("UPDATE booking_passengers SET hold_expires_at=now() WHERE booking_id=$1", [held.id]);
    const results = await gate(bookingGate, held.id, async (enqueue, blocked) => {
      enqueue(expireHolds);
      await blocked(1);
      enqueue(() => patch(held.id, "confirm", 409));
      await blocked(2);
      await expireHolds(); // SKIP LOCKED must return without waiting on the gate.
    });
    assert.ok(results.every(result => !result.error));
    const rows = await assignments(f.journeys[0]);
    assert.equal(rows.find(row => row.id === held.id).booking_status, "EXPIRED");
    assert.equal(rows.find(row => row.id === held.id).seat_assignment_status, "RELEASED");
    assert.equal(rows.find(row => row.id === queued.id).seat_assignment_status, "CONFIRMED");
    assert.equal(rows.find(row => row.id === queued.id).seat_id, f.acSeat);
  });

  test("SQL punctuation is rejected in identifiers and preserved as literal passenger data", async () => {
    const f = await inventory();
    const query = new URLSearchParams({ from: f.from + "'", to: f.to, date: f.dates[0] });
    await request(`/trains/search?${query}`, 400);
    await request(`/journeys/${f.journeys[0]}%27/seats?coachId=${f.coach}`, 400);
    const name = "O'Neil (QA)";
    const { data } = await request("/bookings", 201, jsonRequest({
      journeyId: f.journeys[0], passengers: [passenger(f.acSeat, { name })],
    }));
    const result = await pool.query("SELECT passenger_name FROM booking_passengers WHERE booking_id=$1", [data.id]);
    assert.deepEqual(result.rows, [{ passenger_name: name }]);
  });
};
