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
  const body = response.status === 204 ? null : await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return options?.captureHeaders ? { body, headers: response.headers } : body;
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
  await transition(booking.id, "confirm", 200);
  assert.equal((await transition(booking.id, "cancel", 200)).booking.booking_status, "CANCELLED");
  const cancelled = (await request(`/bookings/${booking.id}`, 200)).data.passengers;
  assert.ok(cancelled.every(row => row.seat_assignment_status === "RELEASED"));
  await transition(booking.id, "cancel", 200);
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
  assert.equal((await transition(booking.id, "cancel", 409)).code, "INVALID_SEAT_HOLD");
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
const { inflateSync } = require("node:zlib");

function pdfText(buffer) {
  const content = buffer.toString("latin1");
  return [...content.matchAll(/\/Filter \/FlateDecode[\s\S]*?stream\r?\n([\s\S]*?)\r?\nendstream/g)]
    .flatMap(match => {
      const decoded = inflateSync(Buffer.from(match[1],"latin1")).toString("latin1");
      return [...decoded.matchAll(/\[((?:<[^>]+>\s*-?[0-9.]+\s*)+)\] TJ/g)].map(line =>
        [...line[1].matchAll(/<([a-f0-9]+)>/gi)].map(part => Buffer.from(part[1],"hex").toString("latin1")).join(""));
    }).join("\n");
}

test("selective cancellation and refund survive concurrent retries while the other passengers keep their berths", async () => {
  const client = await pool.connect();
  let group;
  try { group = await seed(client, { password:crypto.randomBytes(24).toString("hex") }); } finally { client.release(); }
  const segment = { from: group.from, to: group.to };
  const { data: booking } = await request("/bookings",201,bookingRequest(
    group.seats.slice(0,4).map((seatId,index) => passenger(seatId,{ name:"Sample Passenger " + (index+1) })),
    group.journeys[0],segment));
  const root = "/bookings/" + booking.id;
  async function ticket(expected, token = ownerToken) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${root}/ticket`, {
      headers:token ? { Authorization:"Bearer " + token } : {},
    });
    assert.equal(response.status,expected);
    if (expected === 200) {
      assert.match(response.headers.get("content-type"),/^application\/pdf/);
      assert.match(response.headers.get("content-disposition"),new RegExp(booking.pnr));
      assert.equal(response.headers.get("cache-control"),"no-store");
      return pdfText(Buffer.from(await response.arrayBuffer()));
    }
    await response.text();
  }
  await ticket(401,null);
  const other = await require("../src/auth/sessions").createSession(pool,group.userId);
  await ticket(404,require("../src/auth/tokens").issueAccessToken(group.userId,other.id));
  await ticket(409);
  await Promise.all([transition(booking.id,"confirm",200),transition(booking.id,"confirm",200)]);
  const before = await ticket(200);
  assert.match(before,/Electronic Reservation Ticket/);
  assert.match(before,/NOT VALID FOR TRAVEL/);
  assert.match(before,/Sample Passenger 4/);
  assert.match(before,new RegExp(booking.pnr));
  const selection = id => jsonRequest({ passengerIds:[id] });
  const id = booking.passengers[0].passenger_id;
  await request(root + "/cancel-passengers",400,selection(2147483647));
  // An isolated test-only constraint forces the event insertion to fail after the refund and release.
  await pool.query(`ALTER TABLE booking_mail_outbox ADD CONSTRAINT qa_force_cancel_rollback
    CHECK (event_key <> 'CANCELLATION_PARTIAL:${booking.id}:${id}') NOT VALID`);
  try {
    await request(root + "/cancel-passengers",500,selection(id));
    const unchanged = (await request(root,200)).data;
    assert.equal(unchanged.fare.refund_paise,0);
    assert.equal(unchanged.passengers[0].reservation_status,"CONFIRMED");
  } finally {
    await pool.query("ALTER TABLE booking_mail_outbox DROP CONSTRAINT qa_force_cancel_rollback");
  }
  await Promise.all([request(root + "/cancel-passengers",200,selection(id)),
    request(root + "/cancel-passengers",200,selection(id))]);
  const actual = (await request(root,200)).data;
  assert.equal(actual.pnr,booking.pnr);
  assert.equal(actual.booking_status,"CONFIRMED");
  assert.deepEqual(actual.passengers.map(p => p.reservation_status),["CANCELLED","CONFIRMED","CONFIRMED","CONFIRMED"]);
  assert.deepEqual(actual.fare,{ original_paise:200000,active_paise:150000,fee_paise:0,refund_paise:50000 });
  const seats = (await request(availability("coachId=" + group.coach,group.journeys[0]),200)).data;
  assert.deepEqual(seats.slice(0,4).map(row => row.is_available),[true,false,false,false]);
  const after = await ticket(200);
  assert.match(after,/Sample Passenger 1.*CANCELLED/);
  assert.match(after,/Refund recorded INR 500\.00/);
  await transition(booking.id,"cancel",200);
  await transition(booking.id,"cancel",200);
  const final = (await request(root,200)).data;
  assert.equal(final.booking_status,"CANCELLED");
  assert.equal(final.fare.refund_paise,200000);
  const rows = (await pool.query("SELECT kind FROM booking_mail_outbox WHERE booking_id=$1 ORDER BY id",[booking.id])).rows;
  assert.deepEqual(rows.map(row => row.kind),["BOOKING_CONFIRMED","CANCELLATION_PARTIAL","CANCELLATION_FULL"]);
});

test("booking email retries after SMTP failure and attaches a current PDF without rolling back the booking", async () => {
  const { data: booking } = await book([fixture.seats.at(-1)],201,fixture.journeys[1]);
  await transition(booking.id,"confirm",200);
  const { deliverNext } = require("../src/mail/outbox");
  const { setTestSender } = require("../src/mail/transport");
  let attempted = 0;
  let attachment;
  setTestSender(async message => {
    if (!message.subject.includes(booking.pnr)) return;
    attempted++;
    if (attempted === 1) throw Object.assign(new Error("Mock transient SMTP failure"),{ code:"ECONNECTION" });
    attachment = message.attachments[0];
  });
  const state = async () => (await pool.query(`SELECT id,state,attempts,next_attempt_at>clock_timestamp() AS backing_off
    FROM booking_mail_outbox WHERE booking_id=$1`,[booking.id])).rows[0];
  for (let count=0; count<500 && attempted === 0; count++) {
    if (!await deliverNext()) break;
  }
  const failed = await state();
  assert.equal(attempted,1);
  assert.equal(failed.state,"PENDING");
  assert.equal(failed.attempts,1);
  assert.equal(failed.backing_off,true);
  assert.equal((await request("/bookings/" + booking.id,200)).data.booking_status,"CONFIRMED");
  await pool.query(`UPDATE booking_mail_outbox SET state='SENDING',lease_id=$2,lease_until=clock_timestamp()-interval '1 second'
    WHERE id=$1`,[failed.id,crypto.randomUUID()]);
  assert.equal(await deliverNext(),true);
  assert.equal(attempted,2);
  assert.equal((await state()).state,"SENT");
  assert.match(pdfText(attachment.content),new RegExp(booking.pnr));
});
