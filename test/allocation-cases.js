const assert = require("node:assert/strict");
const { test } = require("node:test");
const { seed } = require("../db/seed");

module.exports = ({ request, jsonRequest, pool }) => {
  async function fresh() {
    const client = await pool.connect();
    try { return await seed(client); } finally { client.release(); }
  }
  const rider = (index, berthPreference = null) => ({ name: "Group " + index, age: 30, berthPreference });
  const automatic = (fixture, classCode, passengers, other = {}) => jsonRequest({
    journeyId: fixture.journeys[0], passengers,
    allocation: { coachClass: classCode, preferSameCoach: true, preferNearby: true, ...other.allocation },
    from: other.from || fixture.from, to: other.to || fixture.to,
    allowWaitlist: other.allowWaitlist ?? false,
  });
  const action = (id, name, status = 200) => request("/bookings/" + id + "/" + name, status, { method: "PATCH" });

  test("automatic group allocation considers preferences and adjacency and reports class counts", async () => {
    const fixture = await fresh();
    const preferences = ["LOWER", "MIDDLE", "UPPER", "SIDE LOWER"];
    await pool.query(`UPDATE seats s SET berth_type = pref.type
      FROM unnest($1::integer[], $2::text[]) AS pref(id,type) WHERE s.id = pref.id`, [fixture.seats.slice(0,4), preferences]);
    const passengers = preferences.map((type, index) => rider(index, type));
    const { data: outbound } = await request("/bookings", 201, automatic(fixture, "SL", passengers, { to: fixture.via }));
    assert.equal(outbound.booking_status, "PENDING");
    assert.deepEqual(outbound.passengers.map(p => p.berth_type), preferences);
    assert.equal(new Set(outbound.passengers.map(p => p.coach_number)).size, 1);
    assert.equal(new Set(outbound.passengers.map(p => p.seat_id)).size, 4);
    await action(outbound.id, "confirm");

    const { data: onward } = await request("/bookings", 201, automatic(fixture, "SL", passengers, { from: fixture.via }));
    assert.deepEqual(onward.passengers.map(p => p.seat_id), outbound.passengers.map(p => p.seat_id));
    const summary = await request(`/journeys/${fixture.journeys[0]}/availability?` +
      new URLSearchParams({ from: fixture.from, to: fixture.to }), 200);
    assert.equal(summary.classes.find(item => item.coachClass === "SL").available, 7);
    await action(onward.id, "cancel");
    await action(outbound.id, "cancel");
    const nextDate = await request("/trains/search?" + new URLSearchParams({
      from: fixture.via, to: fixture.to, date: fixture.dates[1], dateKind: "boarding",
    }), 200);
    assert.equal(nextDate.data[0].journey_date, fixture.dates[0]);
    assert.equal(nextDate.data[0].boarding_date, fixture.dates[1]);
  });

  test("concurrent automatic calls arbitrate the same berth and queues promote without partial writes", async () => {
    const fixture = await fresh();
    const reserve = (expected, extra) => request("/bookings", expected, automatic(fixture, "3A", [rider(1)], extra));
    // An all-berth two-person request cannot commit one passenger on a one-seat class.
    const denied = await request("/bookings", 409, automatic(fixture, "3A", [rider(1), rider(2)],
      { allocation: { allConfirmed: true }, allowWaitlist: true }));
    assert.equal(denied.code, "INSUFFICIENT_BERTHS");
    const empty = await pool.query("SELECT count(*)::int AS n FROM bookings WHERE journey_id=$1", [fixture.journeys[0]]);
    assert.equal(empty.rows[0].n, 0);
    const outcomes = await Promise.all([0,1].map(async () => {
      try { return (await reserve(201)).data; }
      catch (error) { assert.match(error.message, /INSUFFICIENT_BERTHS/); return null; }
    }));
    const [held] = outcomes.filter(Boolean);
    assert.equal(outcomes.filter(Boolean).length, 1);
    const queued = [];
    for (const expected of ["RAC", "RAC", "WAITLISTED"]) {
      const { data } = await reserve(201, { allowWaitlist: true });
      assert.equal(data.booking_status, expected);
      queued.push(data);
    }
    const { queue } = await request(`/journeys/${fixture.journeys[0]}/availability`, 200);
    assert.deepEqual(queue, { racCapacity: 2, racAvailable: 0, waitlisted: 1 });
    await action(held.id, "cancel");
    assert.equal((await request("/bookings/" + queued[0].id, 200)).data.booking_status, "CONFIRMED");
    for (const booking of queued) await action(booking.id, "cancel");
  });

  test("station autocomplete limits a large catalog and ranks an exact code first", async () => {
    await pool.query(`INSERT INTO stations(code,name,city,state)
      SELECT 'ZZX' || n,'Catalog test station ' || n,'','' FROM generate_series(1,1400) n ON CONFLICT (code) DO NOTHING`);
    const matches = await request("/stations?q=Catalog%20test&limit=12", 200);
    assert.equal(matches.data.length, 12);
    assert.equal(matches.nextPage, 2);
    const exact = await request("/stations?q=zzx109&limit=12", 200);
    assert.equal(exact.data[0].code, "ZZX109");
  });

  test("an expired automatic hold releases the entire group and cannot be confirmed", async () => {
    const fixture = await fresh();
    const { data } = await request("/bookings", 201, automatic(fixture, "SL", [rider(1), rider(2)]));
    await pool.query("UPDATE booking_passengers SET hold_expires_at = now() - interval '1 second' WHERE booking_id=$1", [data.id]);
    await action(data.id, "confirm", 409);
    await require("../src/services/holds.service").expireHolds();
    const expired = await request("/bookings/" + data.id, 200);
    assert.equal(expired.data.booking_status, "EXPIRED");
    assert.ok(expired.data.passengers.every(passenger => passenger.reservation_status === "EXPIRED"));
    const summary = await request(`/journeys/${fixture.journeys[0]}/availability`, 200);
    assert.equal(summary.classes.find(item => item.coachClass === "SL").available, 11);
  });
};
