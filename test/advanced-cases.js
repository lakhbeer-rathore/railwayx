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

  async function detail(booking) {
    return (await request(`/bookings/${booking.id}`, 200)).data;
  }

  function cancel(booking) {
    return request(`/bookings/${booking.id}/cancel`, 200, { method: "PATCH" });
  }

  async function optIn(fixture, seats, segment) {
    return (await book(fixture, seats, segment, 201, { allowWaitlist: true })).data;
  }

  function racCapacity(fixture, capacity) {
    return pool.query("UPDATE train_journeys SET rac_capacity = $2 WHERE id = $1", [fixture.journeys[0], capacity]);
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
    assert.deepEqual(read.data.segment, { ...last, from_sequence: 2, to_sequence: 3,
      from_name: "Synthetic Junction", to_name: "Synthetic Terminus" });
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

  test("RAC capacity and FIFO waitlist are distinct from full berths", async () => {
    const f = await inventory();
    await racCapacity(f, 1);
    const { data: held } = await book(f, [f.acSeat]);
    await book(f, [f.acSeat], undefined, 400, { allowWaitlist: "true" });
    const rac = await optIn(f, [f.acSeat]);
    const first = await optIn(f, [f.acSeat]);
    const second = await optIn(f, [f.acSeat]);
    assert.equal(rac.booking_status, "RAC");
    assert.equal(rac.passengers[0].seat_id, null);
    assert.equal(rac.passengers[0].reservation_status, "RAC");
    assert.equal(first.booking_status, "WAITLISTED");
    assert.equal(first.passengers[0].waitlist_position, 1);
    assert.equal(second.passengers[0].waitlist_position, 2);
    await assert.rejects(racCapacity(f, 0), { code: "23514" });
    await request(`/bookings/${rac.id}/confirm`, 409, { method: "PATCH" });

    await cancel(held);
    assert.equal((await detail(rac)).passengers[0].seat_id, f.acSeat);
    assert.equal((await detail(rac)).booking_status, "CONFIRMED");
    assert.equal((await detail(first)).booking_status, "RAC");
    assert.equal((await detail(second)).passengers[0].waitlist_position, 1);
    await cancel(first);
    assert.equal((await detail(first)).passengers[0].reservation_status, "CANCELLED");
    assert.equal((await detail(second)).booking_status, "RAC");
  });

  test("opt-in group keeps available berths and promotes remaining passengers without a second confirmation", async () => {
    const f = await inventory();
    await racCapacity(f, 0);
    const { data: held } = await book(f, [f.acSeat, f.seats[0]]);
    const group = await optIn(f, [f.acSeat, f.seats[0]]);
    assert.equal(group.booking_status, "PARTIAL");
    assert.deepEqual(group.passengers.map(row => row.reservation_status), ["WAITLISTED", "CONFIRMED"]);
    assert.notEqual(group.passengers[1].seat_id, f.seats[0]);
    assert.equal(group.passengers[1].requested_seat_id, f.seats[0]);
    await cancel(held);
    assert.equal((await detail(group)).booking_status, "CONFIRMED");
    await cancel(group);
    assert.ok((await detail(group)).passengers.every(row => row.reservation_status === "CANCELLED"));
  });

  test("expiry promotes only segment-eligible waiters and preserves adjacent allocations", async () => {
    const f = await inventory();
    await racCapacity(f, 0);
    const first = { from: f.from, to: f.via };
    const last = { from: f.via, to: f.to };
    const { data: due } = await book(f, [f.acSeat], first);
    const { data: adjacent } = await book(f, [f.acSeat], last);
    const whole = await optIn(f, [f.acSeat]);
    const eligible = await optIn(f, [f.acSeat], first);
    assert.equal(whole.passengers[0].waitlist_position, 1);
    assert.equal(eligible.passengers[0].waitlist_position, 2);
    await pool.query("UPDATE booking_passengers SET hold_expires_at = now() WHERE booking_id=$1", [due.id]);
    await Promise.all([expireHolds(), expireHolds()]);
    assert.equal((await detail(due)).passengers[0].reservation_status, "EXPIRED");
    assert.equal((await detail(adjacent)).booking_status, "PENDING");
    assert.equal((await detail(whole)).booking_status, "WAITLISTED");
    assert.equal((await detail(eligible)).booking_status, "CONFIRMED");
    assert.equal((await detail(eligible)).passengers[0].seat_id, f.acSeat);
  });

  test("concurrent cancellation promotions confirm at most one waiter for an overlapping segment", async () => {
    const f = await inventory();
    await racCapacity(f, 0);
    const { data: first } = await book(f, [f.acSeat], { from: f.from, to: f.via });
    const { data: last } = await book(f, [f.acSeat], { from: f.via, to: f.to });
    const oldest = await optIn(f, [f.acSeat]);
    const later = await optIn(f, [f.acSeat]);
    await Promise.all([cancel(first), cancel(last)]);
    assert.equal((await detail(oldest)).booking_status, "CONFIRMED");
    const waiting = await detail(later);
    assert.equal(waiting.booking_status, "WAITLISTED");
    assert.equal(waiting.passengers[0].seat_id, null);
    assert.equal(waiting.passengers[0].waitlist_position, 1);
  });

  test("parallel queue admissions cannot exceed the configured RAC capacity", async () => {
    const f = await inventory();
    await racCapacity(f, 1);
    await book(f, [f.acSeat]);
    const entries = await Promise.all([optIn(f, [f.acSeat]), optIn(f, [f.acSeat])]);
    assert.deepEqual(entries.map(row => row.booking_status).sort(), ["RAC", "WAITLISTED"]);
    const active = await pool.query(
      "SELECT rac_slot FROM booking_passengers WHERE journey_id = $1 AND seat_assignment_status = 'RAC'",
      [f.journeys[0]]
    );
    assert.deepEqual(active.rows, [{ rac_slot: 1 }]);
  });
};
