const assert = require("node:assert/strict");
const { test } = require("node:test");
const { seed } = require("../db/seed");
const { expireHolds, startExpiryWorker } = require("../src/services/holds.service");

module.exports = function advancedCases({ request, jsonRequest, pool, passenger }) {
  async function inventory() {
    const client = await pool.connect();
    try {
      return await seed(client);
    } finally {
      client.release();
    }
  }

  function book(fixture, seats, segment, status = 201, extra = {}) {
    return request("/bookings", status, jsonRequest({
      journeyId: fixture.journeys[0], passengers: seats.map(id => passenger(id)), ...segment, ...extra,
    }));
  }

  async function available(fixture, seat, segment = {}) {
    const query = new URLSearchParams({ coachId: fixture.coach, ...segment });
    const { data } = await request(`/journeys/${fixture.journeys[0]}/seats?${query}`, 200);
    return data.find(row => row.seat_id === seat).is_available;
  }

  test("segment availability, adjacent allocation, validation, and lookup", async () => {
    const f = await inventory();
    const seat = f.seats[0];
    const first = { from: f.from, to: f.via };
    const last = { from: f.via, to: f.to };
    const { data } = await book(f, [seat], first);
    assert.equal(data.travel_segment, "[1,2)");
    assert.equal(await available(f, seat, first), false);
    assert.equal(await available(f, seat, last), true);
    assert.equal(await available(f, seat), false);
    const adjacent = await book(f, [seat], last);
    assert.equal(adjacent.data.travel_segment, "[2,3)");
    const read = await request(`/bookings/${adjacent.data.id}`, 200);
    assert.deepEqual(read.data.segment, { ...last, from_sequence: 2, to_sequence: 3 });
    assert.equal(read.data.passengers[0].travel_segment, "[2,3)");
    assert.equal((await book(f, [seat], { from: f.from, to: f.to }, 409)).code, "SEAT_CONFLICT");
    for (const invalid of [{ from: f.from }, { from: "UNKNOWN", to: f.via }, { from: f.to, to: f.from }]) {
      await book(f, [f.seats[1]], invalid, 400);
    }
    const query = new URLSearchParams({ coachId: f.coach, from: f.to, to: f.from });
    await request(`/journeys/${f.journeys[0]}/seats?${query}`, 400);
  });

  test("concurrent overlapping segments conflict while concurrent adjacent segments both commit", async () => {
    const f = await inventory();
    const first = { from: f.from, to: f.via };
    const last = { from: f.via, to: f.to };
    const sameSeat = [f.seats[0]];
    const differentSeat = [f.seats[1]];
    const held = await Promise.all([book(f, sameSeat, first), book(f, sameSeat, last)]);
    assert.equal(new Set(held.map(result => result.data.id)).size, 2);
    const overlap = await Promise.allSettled([
      book(f, differentSeat, first), book(f, differentSeat, { from: f.from, to: f.to }),
    ]);
    assert.equal(overlap.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(overlap.find(result => result.status === "rejected").reason.actual, 409);
  });

  test("PostgreSQL exclusion constraint rejects a direct overlapping insert", async () => {
    const f = await inventory();
    const { data } = await book(f, [f.seats[0]], { from: f.from, to: f.via });
    await assert.rejects(pool.query(`
      INSERT INTO booking_passengers
        (booking_id, journey_id, seat_id, passenger_name, age, travel_segment, seat_assignment_status)
      SELECT id, journey_id, $2, 'Conflict fixture', 30, travel_segment, 'CONFIRMED'
      FROM bookings WHERE id = $1
    `, [data.id, f.seats[0]]), { code: "23P01", constraint: "ex_active_journey_seat_segment" });
  });

  test("periodic expiry releases an entire hold and preserves booking history", async () => {
    const f = await inventory();
    const seats = f.seats.slice(0, 2);
    const { data: booking } = await book(f, seats);
    const detail = async () => (await request(`/bookings/${booking.id}`, 200)).data;
    const held = await detail();
    assert.ok(held.passengers.every(row => Date.parse(row.hold_expires_at) - Date.parse(held.booked_at) === 120000));
    await pool.query("UPDATE booking_passengers SET hold_expires_at = now() - interval '1 second' WHERE booking_id=$1 AND seat_id=$2", [booking.id, seats[0]]);

    const stop = startExpiryWorker(20);
    try {
      const deadline = Date.now() + 5000;
      let result = await detail();
      while (result.booking_status !== "EXPIRED" && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 25));
        result = await detail();
      }
      assert.equal(result.booking_status, "EXPIRED");
      assert.ok(result.passengers.every(row => row.seat_assignment_status === "RELEASED" && row.hold_expires_at));
    } finally {
      stop();
    }
    assert.equal(await available(f, seats[0]), true);
    assert.equal(await available(f, seats[1]), true);
    await request(`/bookings/${booking.id}/confirm`, 409, { method: "PATCH" });
  });

  test("parallel expiry workers and confirmation cannot revive a due hold", async () => {
    const f = await inventory();
    const { data: due } = await book(f, [f.seats[0]]);
    const { data: valid } = await book(f, [f.seats[1]]);
    await request(`/bookings/${valid.id}/confirm`, 200, { method: "PATCH" });
    await pool.query("UPDATE booking_passengers SET hold_expires_at = now() WHERE booking_id=$1", [due.id]);
    await Promise.all([
      expireHolds(), expireHolds(),
      request(`/bookings/${due.id}/confirm`, 409, { method: "PATCH" }),
    ]);
    assert.equal((await request(`/bookings/${due.id}`, 200)).data.booking_status, "EXPIRED");
    assert.equal((await request(`/bookings/${valid.id}`, 200)).data.booking_status, "CONFIRMED");
    assert.equal(await expireHolds(), 0);
    await book(f, [f.seats[0]]);
  });
};
