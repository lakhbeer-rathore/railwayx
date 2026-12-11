const assert = require("node:assert/strict");
const { EventEmitter, once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { before, after, test } = require("node:test");
const { io } = require("socket.io-client");
const { isolatedConfig } = require("../db/setup");
const { seed } = require("../db/seed");

process.env.DB_NAME = isolatedConfig("test").database;
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "warn";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.REDIS_URL = "";
process.env.TRACKING_MODE = "demo";
process.env.TRACKING_TIME_SCALE = "60";
process.env.TRACKING_DELAY_MINUTES = "2";
process.env.TRACKING_DEMO_LEAD_SECONDS = "0";
process.env.TRACKING_ALLOWED_ORIGINS = "http://localhost:8080";
process.env.TRACKING_INTERVAL_MS = "50";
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
  const streams = [[], [], []];
  for (const [index, socket] of [one, two, other].entries()) {
    socket.on("tracking:position", update => streams[index].push(update.journeyId));
  }
  const first = receive(one, "tracking:position");
  const same = receive(two, "tracking:position");
  const different = receive(other, "tracking:position");
  await advance(60);
  const moved = await first;
  assert.equal(moved.journeyId, fixture.journeys[0]);
  assert.notDeepEqual([moved.latitude, moved.longitude], [a.latitude, a.longitude]);
  assert.equal((await same).journeyId, fixture.journeys[0]);
  assert.equal((await different).journeyId, fixture.journeys[1]);
  await Promise.all([one, two, other].map(socket => send(socket, "journey:unsubscribe", 2147483647)));
  assert.deepEqual(streams, [[fixture.journeys[0]], [fixture.journeys[0]], [fixture.journeys[1]]]);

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
  const socket = await connected({ reconnection: true, reconnectionDelay: 50, randomizationFactor: 0 });
  await subscribe(socket, fixture.journeys[0]);
  const ready = receive(socket, "connect");
  socket.io.engine.close();
  await advance(120);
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

test("socket message budget disconnects a client flooding unsupported events", async () => {
  const socket = await connected();
  const disconnected = receive(socket, "disconnect");
  for (let index = 0; index < 31; index++) socket.emit("tracking:publish", {});
  assert.equal(await disconnected, "io server disconnect");
});

test("socket caps concurrent journey subscriptions and releases capacity on unsubscribe", async () => {
  const client = await pool.connect();
  const journeys = fixture.journeys.slice(0, 2);
  try {
    for (let index = 0; index < 2; index++) journeys.push(...(await seed(client)).journeys.slice(0, 2));
  } finally {
    client.release();
  }
  const socket = await connected();
  for (const id of journeys.slice(0, 5)) await subscribe(socket, id);
  assert.equal((await send(socket, "journey:subscribe", journeys[5])).code, "SUBSCRIPTION_LIMIT");
  await send(socket, "journey:unsubscribe", journeys[0]);
  assert.equal((await subscribe(socket, journeys[5])).journeyId, journeys[5]);
  socket.disconnect();
});

test("REST exposes simulated snapshot, route progress and ETA without private data", async () => {
  const id = fixture.journeys[1];
  const endpoint = `${url}/api/tracking/${id}`;
  async function data(suffix) {
    const response = await fetch(endpoint + suffix);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const json = await response.json();
    assert.equal(json.success, true);
    assert.equal(json.data.simulated, true);
    return json.data;
  }
  const snapshot = await data("");
  assert.equal(snapshot.journeyId, id);
  assert.equal(snapshot.passengers, undefined);
  assert.equal(snapshot.movementStatus, "MOVING");
  const progress = await data("/progress");
  assert.deepEqual(progress.stops.map(stop => stop.code), [fixture.from, fixture.via, fixture.to]);
  assert.deepEqual(progress.stops.map(stop => stop.progressStatus), ["LAST_REPORTED", "UPCOMING", "UPCOMING"]);
  assert.equal(progress.progressPercent, snapshot.progressPercent);
  const eta = await data("/eta");
  assert.equal(eta.scheduledArrivalAt, "2030-03-02T19:30:00.000Z");
  assert.equal(eta.estimatedArrivalAt, "2030-03-02T19:32:00.000Z");
  assert.equal(eta.etaSeconds, 172);
  assert.equal((await fetch(`${url}/api/tracking/invalid`)).status, 400);
  assert.equal((await fetch(`${url}/api/tracking/2147483647`)).status, 404);
});

test("tracking demo and its local assets are served over HTTP", async () => {
  const response = await fetch(`${url}/tracking/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(await response.text(), /Simulated locations and arrivals/);
  for (const asset of ["/tracking/demo.js", "/tracking/style.css", "/socket.io/socket.io.js"]) {
    const served = await fetch(url + asset);
    assert.equal(served.status, 200);
    assert.ok((await served.text()).length > 0);
  }
});

test("timetable mode projects deterministically from the scheduled origin", async () => {
  const { getJourney } = require("../src/tracking/repository");
  const { prepareJourney, project } = require("../src/tracking/model");
  const route = prepareJourney(await getJourney(fixture.journeys[1]));
  const options = { mode: "timetable", timeScale: 2, delayMinutes: 0 };
  const beforeDeparture = project(route, route.start - 60000, options, started).snapshot;
  assert.equal(beforeDeparture.movementStatus, "SCHEDULED");
  assert.equal(beforeDeparture.etaSeconds, 5460);
  const halfway = project(route, route.start + 45 * 60000, options, started).snapshot;
  assert.equal(halfway.movementStatus, "MOVING");
  assert.equal(halfway.progressPercent, 25);
  assert.deepEqual(project(route, route.start + 45 * 60000, options, started + 60000).snapshot, halfway);
});

test("the periodic scheduler produces updates and stops after shutdown", async () => {
  const { createTracker } = require("../src/tracking/tracker");
  const events = new EventEmitter();
  let clock = started;
  let emitted = 0;
  const tracker = createTracker({
    clock: () => clock, hasSubscribers: () => true, closeRoom: () => {},
    publish: (id, event, payload) => {
      emitted++;
      events.emit(event, payload);
    },
  });
  const id = fixture.journeys[1];
  try {
    tracker.watch(await tracker.read(id));
    const update = receive(events, "tracking:position");
    clock += 60000;
    tracker.start();
    assert.equal((await update).journeyId, id);
  } finally {
    await tracker.stop();
  }
  const before = emitted;
  clock += 60000;
  await tracker.tick();
  assert.equal(emitted, before);
});

test("application shutdown closes active sockets and HTTP", async () => {
  const socket = await connected();
  const disconnected = receive(socket, "disconnect");
  await running.shutdown();
  await disconnected;
  assert.equal(running.server.listening, false);
  assert.equal(socket.connected, false);
});
