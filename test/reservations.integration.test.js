const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { once } = require("node:events");
const { before, after, test } = require("node:test");
const { isolatedConfig } = require("../db/setup");
const express = require("express");

const config = isolatedConfig("test");
process.env.DB_NAME = config.database;
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "warn";
process.env.DB_CONNECT_TIMEOUT_MS = "8000";
process.env.DB_IDLE_TIMEOUT_MS = "60000";
process.env.DB_POOL_MAX = "10";
process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_ACCESS_TTL_SECONDS = "900";
process.env.SEAT_HOLD_SECONDS = "120";
process.env.REDIS_URL = "";
process.env.RATE_LIMIT_WINDOW_SECONDS = "60";
process.env.RATE_LIMIT_REGISTER = "30";
process.env.RATE_LIMIT_LOGIN = "30";
const { seed } = require("../db/seed");
const pool = require("../src/db/db");
const app = require("../src/app");
const { authenticate, requireRole } = require("../src/middleware/auth");
const { handleError } = require("../src/http");

let server;
let fixture;
let ownerToken;
const fixturePassword = crypto.randomBytes(24).toString("hex");

before(async () => {
  const client = await pool.connect();
  try {
    const result = await client.query("SELECT current_database() AS name");
    assert.equal(result.rows[0].name, config.database);
    const applied = await client.query(
      "SELECT 1 FROM public.railwayx_schema_migrations WHERE version = $1", ["005_reservation_queues.sql"]
    );
    assert.equal(applied.rowCount, 1, "Run node db/setup.js test first");
    fixture = await seed(client, { password: fixturePassword });
  } finally {
    client.release();
  }
  const testApp = express();
  testApp.get("/api/test-admin", authenticate, requireRole("ADMIN"), (req, res) => res.json({ success: true }));
  testApp.use(app);
  testApp.use(handleError);
  server = testApp.listen(0, "127.0.0.1");
  await once(server, "listening");
  const result = await request("/auth/login", 200, jsonRequest({ email: fixture.email, password: fixturePassword }));
  ownerToken = result.data.accessToken;
});

after(async () => {
  try {
    if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  } finally {
    await pool.end();
  }
});

async function request(path, status, options, token = path.startsWith("/bookings") ? ownerToken : null) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    signal: AbortSignal.timeout(10000), ...options,
    headers: { ...options?.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

function jsonRequest(body) {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function search(date, from = fixture.from, to = fixture.to) {
  return `/trains/search?${new URLSearchParams({ from, to, date })}`;
}

function availability(filter = `coachId=${fixture.coach}`, journey = fixture.journeys[0]) {
  return `/journeys/${journey}/seats?${filter}`;
}

function passenger(seatId, extra = {}) {
  return { name: "Test Rider", age: 32, seatId, ...extra };
}

function bookingRequest(passengers, journeyId = fixture.journeys[0], extra = {}) {
  return jsonRequest({ journeyId, passengers, ...extra });
}

async function book(seats, status = 201, journey) {
  return request("/bookings", status, bookingRequest(seats.map(id => passenger(id)), journey));
}

function transition(id, action, status) {
  return request(`/bookings/${id}/${action}`, status, { method: "PATCH" });
}

test("train search matches ordered stops and scheduled run dates", async () => {
  const results = await request(search(fixture.dates[0], fixture.from.toLowerCase()), 200);
  assert.equal(results.count, 1);
  assert.equal(results.data[0].journey_id, fixture.journeys[0]);
  assert.equal(results.data[0].journey_date, fixture.dates[0]);
  const overnight = await request(search(fixture.dates[0], fixture.via), 200);
  assert.equal(overnight.data[0].departure_day, 1);
  assert.equal(overnight.data[0].journey_id, fixture.journeys[0]);
  assert.equal((await request(search(fixture.dates[0], fixture.to, fixture.from), 200)).count, 0);
  assert.equal((await request(search("2030-03-03"), 200)).count, 0);
  assert.equal((await request(search("2032-02-29"), 200)).count, 0);
});

test("search rejects impossible dates, malformed station codes and ambiguous values", async () => {
  for (const date of ["2026-02-31", "2030-02-29", "2030-13-01", "0000-01-01", "2030-3-1"]) {
    await request(search(date), 400);
  }
  await request(search(fixture.dates[0], fixture.from, fixture.from.toLowerCase()), 400);
  await request(search(fixture.dates[0], "X Y"), 400);
  await request(search(fixture.dates[0]) + "&date=2030-03-02", 400);
});

test("coach and class availability validate journey and train membership", async () => {
  const coach = await request(availability(), 200);
  assert.equal(coach.count, 10);
  assert.ok(coach.data.every(seat => seat.coach_id === fixture.coach && seat.is_available));
  const sameClass = await request(availability("coachClass=sl"), 200);
  assert.equal(sameClass.count, 11);
  assert.deepEqual(new Set(sameClass.data.map(seat => seat.coach_id)),
    new Set([fixture.coach, fixture.secondCoach]));
  assert.equal((await request(availability("coachClass=3A"), 200)).count, 1);
  await request(availability("coachClass=INVALID"), 404);
  await request(availability(`coachId=${fixture.foreignCoach}`), 404);
  await request(availability(undefined, fixture.journeys[2]), 404);
  await request(availability("coachId=9999999999"), 400);
  await request(availability(`coachId=${fixture.coach}&coachClass=SL`), 400);
});

test("multiple passengers can be booked, looked up, confirmed, cancelled and rebooked", async () => {
  const seats = fixture.seats.slice(0, 2);
  const { data: booking } = await book(seats);
  assert.match(booking.pnr, /^[A-F0-9]{20}$/);
  assert.equal(booking.booking_status, "PENDING");
  assert.equal(Number(booking.total_amount), 1000);
  const byId = (await request(`/bookings/${booking.id}`, 200)).data;
  const byPnr = (await request(`/bookings/pnr/${booking.pnr.toLowerCase()}`, 200)).data;
  assert.deepEqual(byId, byPnr);
  assert.deepEqual(byId.passengers.map(row => row.seat_id), seats);
  assert.ok(byId.passengers.every(row => row.seat_assignment_status === "HELD" && row.hold_expires_at));
  const held = (await request(availability(), 200)).data.filter(row => seats.includes(row.seat_id));
  assert.ok(held.every(row => !row.is_available));
  assert.equal((await transition(booking.id, "confirm", 200)).data.booking_status, "CONFIRMED");
  const confirmed = (await request(`/bookings/${booking.id}`, 200)).data.passengers;
  assert.ok(confirmed.every(row => row.seat_assignment_status === "CONFIRMED" && row.hold_expires_at === null));
  await transition(booking.id, "confirm", 409);
  assert.equal((await transition(booking.id, "cancel", 200)).booking.booking_status, "CANCELLED");
  const cancelled = (await request(`/bookings/${booking.id}`, 200)).data.passengers;
  assert.ok(cancelled.every(row => row.seat_assignment_status === "RELEASED"));
  await transition(booking.id, "cancel", 409);
  const released = (await request(availability(), 200)).data.filter(row => seats.includes(row.seat_id));
  assert.ok(released.every(row => row.is_available));
  const retry = await book(seats);
  await transition(retry.data.id, "cancel", 200);
});

test("invalid passengers, IDs, request bodies and seat combinations return client errors", async () => {
  const seat = fixture.seats[2];
  for (const invalid of [null, passenger(seat, { name: "" }), passenger(seat, { name: "a".repeat(101) }),
    passenger(seat, { age: 121 }), passenger(null), passenger(seat, { gender: {} })]) {
    await request("/bookings", 400, bookingRequest([invalid]));
  }
  await request("/bookings", 400, bookingRequest([passenger(seat), passenger(seat)]));
  await request("/bookings", 400, bookingRequest([passenger(seat)], 0));
  await request("/bookings", 404, bookingRequest([passenger(seat)], fixture.journeys[2]));
  await request("/bookings", 404, bookingRequest([passenger(seat)], 2147483647));
  await book([fixture.foreignSeat], 400);
  await book([2147483647], 400);
  await request("/bookings", 400, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{",
  });
  await request("/bookings/pnr/!", 400);
  await request("/bookings/2147483647", 404);
  await transition(2147483647, "cancel", 404);
});

test("duplicate seat conflict rolls back the booking and an earlier passenger insert", async () => {
  const [free, occupied] = fixture.seats.slice(2, 4);
  await book([occupied]);
  const count = async () => (await pool.query(
    "SELECT count(*)::integer AS count FROM bookings WHERE journey_id = $1", [fixture.journeys[0]]
  )).rows[0].count;
  const before = await count();
  assert.equal((await book([free, occupied], 409)).code, "SEAT_CONFLICT");
  assert.equal(await count(), before);
  const assignments = await pool.query(
    "SELECT 1 FROM booking_passengers WHERE journey_id = $1 AND seat_id = $2",
    [fixture.journeys[0], free]
  );
  assert.equal(assignments.rowCount, 0);
  await book([free]);
});

test("competing HTTP requests produce one committed assignment, while another date can reuse the seat", async () => {
  const seat = fixture.seats[4];
  const url = `http://127.0.0.1:${server.address().port}/api/bookings`;
  const responses = await Promise.all([1, 2].map(() => fetch(url, {
    ...bookingRequest([passenger(seat)]),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
    signal: AbortSignal.timeout(5000),
  })));
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  const bodies = await Promise.all(responses.map(response => response.json()));
  assert.equal(bodies.find(body => !body.success).code, "SEAT_CONFLICT");
  await book([seat], 201, fixture.journeys[1]);
  const active = await pool.query(`
    SELECT journey_id FROM booking_passengers
    WHERE seat_id = $1 AND seat_assignment_status = 'HELD' ORDER BY journey_id
  `, [seat]);
  assert.deepEqual(active.rows.map(row => row.journey_id), fixture.journeys.slice(0, 2));
});

test("confirmation rolls back when any hold expired or a legacy passenger has no seat", async () => {
  const seats = fixture.seats.slice(5, 7);
  const { data: booking } = await book(seats);
  await pool.query(`
    UPDATE booking_passengers SET hold_expires_at = now() - interval '1 second'
    WHERE booking_id = $1 AND seat_id = $2
  `, [booking.id, seats[1]]);
  assert.equal((await transition(booking.id, "confirm", 409)).code, "INVALID_SEAT_HOLD");
  const afterExpiry = (await request(`/bookings/${booking.id}`, 200)).data;
  assert.equal(afterExpiry.booking_status, "PENDING");
  assert.ok(afterExpiry.passengers.every(row => row.seat_assignment_status === "HELD"));
  await pool.query(`
    UPDATE booking_passengers
    SET seat_id = NULL, seat_assignment_status = 'RELEASED', hold_expires_at = NULL
    WHERE booking_id = $1 AND seat_id = $2
  `, [booking.id, seats[1]]);
  assert.equal((await transition(booking.id, "confirm", 409)).code, "INVALID_SEAT_HOLD");
  const mixed = (await request(`/bookings/${booking.id}`, 200)).data;
  assert.equal(mixed.booking_status, "PENDING");
  assert.deepEqual(mixed.passengers.map(row => row.seat_assignment_status), ["HELD", "RELEASED"]);
  await transition(booking.id, "cancel", 200);
});

test("availability follows the index even if a legacy booking status disagrees", async () => {
  const seat = fixture.seats[7];
  const { data } = await book([seat]);
  await pool.query("UPDATE bookings SET booking_status = 'FAILED' WHERE id = $1", [data.id]);
  const result = await request(availability(), 200);
  assert.equal(result.data.find(row => row.seat_id === seat).is_available, false);
  assert.equal((await book([seat], 409)).code, "SEAT_CONFLICT");
});

test("PNR collisions retry and stop after a bounded number of attempts", async t => {
  const { data: first } = await book([fixture.seats[8]]);
  const collision = Buffer.from(first.pnr, "hex");
  const randomBytes = crypto.randomBytes;
  let calls = 0;
  const mock = t.mock.method(crypto, "randomBytes", length => {
    calls++;
    return calls === 1 ? collision : randomBytes(length);
  });
  const { data: second } = await book([fixture.seats[9]]);
  assert.notEqual(second.pnr, first.pnr);
  assert.equal(calls, 2);
  await transition(second.id, "cancel", 200);
  mock.mock.mockImplementation(() => collision);
  const exhausted = await book([fixture.seats[9]], 503);
  assert.equal(exhausted.code, "PNR_RETRY_EXHAUSTED");
  assert.equal(mock.mock.callCount(), 7);
  const result = await request(availability(), 200);
  assert.equal(result.data.find(row => row.seat_id === fixture.seats[9]).is_available, true);
});

require("./auth-cases")({
  request, jsonRequest, pool, getFixture: () => fixture, getOwnerToken: () => ownerToken,
  passenger, bookingRequest,
});
require("./advanced-cases")({ request, jsonRequest, pool, passenger });
require("./concurrency-cases")({ request, jsonRequest, pool, passenger });
require("./migration-cases")(pool);
require("./allocation-cases")({ request, jsonRequest, pool });
