const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { before, after, test } = require("node:test");
const { io } = require("socket.io-client");
const { isolatedConfig } = require("../db/setup");
const { seed } = require("../db/seed");

process.env.DB_NAME = isolatedConfig("test").database;
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.REDIS_URL = "";
process.env.TRACKING_MODE = "demo";
process.env.TRACKING_TIME_SCALE = "60";
process.env.TRACKING_DELAY_MINUTES = "2";
process.env.TRACKING_DEMO_LEAD_SECONDS = "0";
process.env.TRACKING_ALLOWED_ORIGINS = "http://localhost:8080";
const pool = require("../src/db/db");
const { startServer } = require("../server");

const started = Date.parse("2026-12-11T06:00:00Z");
let now = started;
let running;
let url;
let fixture;
const clients = new Set();

before(async () => {
  const client = await pool.connect();
  try {
    assert.equal((await client.query("SELECT current_database() AS name")).rows[0].name, process.env.DB_NAME);
    fixture = await seed(client);
  } finally {
    client.release();
  }
  running = startServer({ port: 0, host: "127.0.0.1", trackingOptions: { autoTick: false, clock: () => now } });
  await once(running.server, "listening");
  url = `http://127.0.0.1:${running.server.address().port}`;
});

after(async () => {
  try {
    if (running) await running.shutdown();
    else await pool.end();
  } finally {
    for (const client of clients) client.disconnect();
  }
});

function receive(socket, event) {
  return once(socket, event, { signal: AbortSignal.timeout(4000) }).then(([payload]) => payload);
}

async function connected(options = {}) {
  const socket = io(url, { transports: ["websocket"], autoConnect: false, forceNew: true,
    reconnection: false, timeout: 3000, ...options });
  clients.add(socket);
  const ready = receive(socket, "connect");
  socket.connect();
  await ready;
  return socket;
}

function send(socket, event, journeyId) {
  return socket.timeout(4000).emitWithAck(event, { journeyId });
}

async function subscribe(socket, journeyId) {
  const snapshot = receive(socket, "tracking:snapshot");
  assert.deepEqual(await send(socket, "journey:subscribe", journeyId), { ok: true, journeyId });
  return snapshot;
}

async function advance(seconds) {
  now = started + seconds * 1000;
  await running.tracker.tick();
}

test("Socket.IO validates journey IDs and rejects mutations and untrusted origins", async () => {
  const socket = await connected({ extraHeaders: { Origin: url } });
  try {
    const failure = receive(socket, "tracking:error");
    assert.equal((await send(socket, "journey:subscribe", "missing")).code, "INVALID_JOURNEY");
    assert.equal((await failure).code, "INVALID_JOURNEY");
    assert.equal((await send(socket, "journey:subscribe", 2147483647)).code, "JOURNEY_NOT_FOUND");
    assert.equal((await send(socket, "tracking:position", fixture.journeys[0])).code, "UNSUPPORTED_EVENT");
  } finally {
    socket.disconnect();
  }

  const refused = io(url, { transports: ["websocket"], autoConnect: false, reconnection: false,
    forceNew: true, extraHeaders: { Origin: "https://untrusted.example" } });
  clients.add(refused);
  const failed = receive(refused, "connect_error");
  refused.connect();
  await failed;
  refused.disconnect();

  const allowed = await connected({ extraHeaders: { Origin: "http://localhost:8080" } });
  allowed.disconnect();
});

test("initial snapshot precedes updates and sockets receive only their journey room", async () => {
  const [one, two, other] = await Promise.all([connected(), connected(), connected()]);
  const [a, b, c] = await Promise.all([
    subscribe(one, fixture.journeys[0]), subscribe(two, fixture.journeys[0]), subscribe(other, fixture.journeys[1]),
  ]);
  assert.equal(a.movementStatus, "SCHEDULED");
  assert.equal(a.simulated, true);
  assert.deepEqual(a, b);
  assert.equal(c.journeyId, fixture.journeys[1]);
  assert.equal(a.etaSeconds, 182);
  const first = receive(one, "tracking:position");
  const same = receive(two, "tracking:position");
  const different = receive(other, "tracking:position");
  await advance(60);
  assert.equal((await first).journeyId, fixture.journeys[0]);
  assert.equal((await same).journeyId, fixture.journeys[0]);
  assert.equal((await different).journeyId, fixture.journeys[1]);

  let leaked = 0;
  one.on("tracking:position", () => leaked++);
  assert.equal((await send(one, "journey:unsubscribe", fixture.journeys[0])).ok, true);
  const keep = receive(two, "tracking:position");
  await advance(100);
  assert.equal((await keep).journeyId, fixture.journeys[0]);
  await send(one, "journey:unsubscribe", fixture.journeys[0]); // Socket ordering barrier.
  assert.equal(leaked, 0);
  one.disconnect();
  two.disconnect();
  other.disconnect();
});

test("disconnect and resubscribe gets the current location and a single stream", async () => {
  const socket = await connected();
  await subscribe(socket, fixture.journeys[0]);
  socket.disconnect();
  await advance(120);
  const ready = receive(socket, "connect");
  socket.connect();
  await ready;
  const recovered = await subscribe(socket, fixture.journeys[0]);
  assert.equal(recovered.movementStatus, "MOVING");
  assert.ok(recovered.progressPercent > 20);
  assert.equal((await send(socket, "journey:subscribe", fixture.journeys[0])).ok, true);

  let received = 0;
  socket.on("tracking:position", () => received++);
  const update = receive(socket, "tracking:position");
  await advance(130);
  await update;
  await send(socket, "journey:unsubscribe", fixture.journeys[1]);
  assert.equal(received, 1);
  socket.disconnect();
});

test("simulation emits overnight arrivals, departures, ETA and completion", async () => {
  const socket = await connected();
  const id = fixture.journeys[0];
  const inTransit = await subscribe(socket, id);
  assert.equal(inTransit.delayMinutes, 2);
  assert.equal(inTransit.scheduledArrivalAt, "2030-03-01T19:30:00.000Z");
  assert.equal(inTransit.estimatedArrivalAt, "2030-03-01T19:32:00.000Z");
  assert.ok(inTransit.speedKmh > 0);

  const arrival = receive(socket, "tracking:arrival");
  const eta = receive(socket, "tracking:eta");
  await advance(182);
  assert.equal((await arrival).station.code, fixture.via);
  const stopped = await eta;
  assert.equal(stopped.movementStatus, "AT_STATION");
  assert.equal(stopped.speedKmh, 0);
  assert.equal(stopped.nextStation.code, fixture.to);

  const departure = receive(socket, "tracking:departure");
  await advance(192);
  assert.equal((await departure).station.code, fixture.via);

  const completion = receive(socket, "tracking:completed");
  await advance(362);
  const final = await completion;
  assert.equal(final.movementStatus, "COMPLETED");
  assert.equal(final.progressPercent, 100);
  assert.equal(final.nextStation, null);
  assert.equal(final.speedKmh, 0);
  let later = 0;
  socket.on("tracking:position", () => later++);
  await advance(400);
  await send(socket, "journey:unsubscribe", id);
  assert.equal(later, 0);
  socket.disconnect();
});

test("cancelled journeys publish a terminal snapshot without subsequent updates", async () => {
  const fresh = await pool.connect();
  let next;
  try { next = await seed(fresh); } finally { fresh.release(); }
  now = started + 1000;
  const socket = await connected();
  const id = next.journeys[0];
  await subscribe(socket, id);
  await pool.query("UPDATE train_journeys SET status='CANCELLED' WHERE id=$1", [id]);
  const cancelled = receive(socket, "tracking:cancelled");
  await advance(10);
  assert.equal((await cancelled).movementStatus, "CANCELLED");
  assert.equal((await subscribe(socket, id)).etaSeconds, null);
  socket.disconnect();
});

test("application shutdown closes active sockets and HTTP", async () => {
  const socket = await connected();
  const disconnected = receive(socket, "disconnect");
  await running.shutdown();
  await disconnected;
  assert.equal(running.server.listening, false);
  assert.equal(socket.connected, false);
});
