import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
require('dotenv').config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

test('Vite to PostgreSQL: auth, selection, hold, history, queue and timetable', { timeout: 55000 }, async t => {
  assert.ok(process.env.TEST_DB_NAME, 'Set TEST_DB_NAME to an explicitly isolated PostgreSQL test database');
  const target = require('../../db/setup.js').isolatedConfig('test');
  assert.equal(target.database, process.env.TEST_DB_NAME);
  Object.assign(process.env, {
    DB_NAME: target.database, NODE_ENV: 'test',
    JWT_SECRET: randomBytes(32).toString('hex'),
    HTTP_ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    REDIS_URL: process.env.TEST_REDIS_URL || '', REDIS_NAMESPACE: 'railwayx:frontend:' + randomUUID(),
    LOG_LEVEL: 'silent',
  });
  const codes = new Map();
  require('../../src/mail/transport.js').setTestSender(async ({ to,text }) => {
    const code = /code is (\d{6})/.exec(text)?.[1];
    if (code) codes.set(to,code);
  });
  const pool = require('../../src/db/db.js');
  const client = await pool.connect();
  let fixture;
  try {
    assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name, target.database);
    fixture = await require('../../db/seed.js').seed(client);
  } finally {
    client.release();
  }
  const backend = require('../../server.js').startServer({ host: '127.0.0.1', port: 0 });
  t.after(() => backend.shutdown());
  await once(backend.server, 'listening');
  process.env.RAILWAYX_BACKEND_ORIGIN = 'http://127.0.0.1:' + backend.server.address().port;
  const vite = await createServer({ logLevel: 'silent', server: { port: 0, hmr: false } });
  t.after(() => vite.close());
  await vite.listen();
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  process.env.VITE_API_BASE_URL = base + '/api';
  const { get, post, patch, listStations } = await import('../src/services/api.js');
  assert.match(await (await fetch(base)).text(), /id="root"/);
  assert.equal((await get('/ready')).dependencies.postgres, 'up');
  const stations = await listStations();
  assert.ok(stations.some(station => station.code === fixture.from));
  const credentials = { email: `${randomUUID()}@example.test`, password: 'Synthetic-Password-123' };
  await assert.rejects(post('/auth/register', { ...credentials, name: '' }), { status: 400 });
  async function register(credentials, name) {
    const { data } = await post('/auth/register', { ...credentials, name, confirmPassword: credentials.password });
    await post('/auth/verify', { challengeId: data.challengeId, otp: codes.get(credentials.email) });
  }
  await register(credentials, 'Synthetic Rider');
  const login = (await post('/auth/login', credentials)).data;
  const auth = { token: login.accessToken };
  assert.equal((await get('/auth/me', auth)).data.email, credentials.email);
  await assert.rejects(get('/bookings'), { status: 401 });
  const expired = require('jsonwebtoken').sign({ sub: String(login.user.id), exp: Math.floor(Date.now() / 1000) - 1 },
    Buffer.from(process.env.JWT_SECRET, 'hex'), { issuer: 'railwayx', audience: 'railwayx-api' });
  await assert.rejects(get('/bookings', { token: expired }), { status: 401 });

  const segment = { from: fixture.from, to: fixture.to };
  const search = date => get('/trains/search', { params: { ...segment, date } });
  assert.equal((await search('2099-01-01')).count, 0);
  const train = (await search(fixture.dates[0])).data[0];
  const journeyId = train.journey_id;
  assert.equal(journeyId, fixture.journeys[0]);
  assert.ok((await get('/coaches/' + train.id)).data.some(coach => coach.coach_class === 'SL'));
  const availability = coachClass => get(`/journeys/${journeyId}/seats`, { params: { ...segment, coachClass } });
  const seats = (await availability('SL')).data.filter(seat => seat.is_available);
  const passengers = seats.slice(0, 2).map(seat => ({ name: 'Synthetic passenger', age: 25, seatId: seat.seat_id }));
  const endpoint = '/bookings';
  const book = async (passengers, allowWaitlist = false) =>
    (await post(endpoint, { journeyId, ...segment, passengers, allowWaitlist }, auth)).data;

  const hold = await book(passengers);
  assert.equal(hold.booking_status, 'PENDING');
  assert.ok(hold.passengers.every(p => p.hold_expires_at));
  await assert.rejects(book(passengers), { status: 409, code: 'SEAT_CONFLICT' });
  await patch(`${endpoint}/${hold.id}/confirm`, auth);
  const byPnr = `${endpoint}/pnr/${hold.pnr}`;
  assert.equal((await get(byPnr, auth)).data.booking_status, 'CONFIRMED');
  assert.ok((await get(endpoint + '?limit=10', auth)).data.some(b => b.id === hold.id));
  const otherCredentials = { ...credentials, email: `${randomUUID()}@example.test` };
  await register(otherCredentials, 'Other synthetic user');
  const other = (await post('/auth/login', otherCredentials)).data;
  await assert.rejects(get(byPnr, { token: other.accessToken }), { status: 404 });
  await patch(`${endpoint}/${hold.id}/cancel`, auth);
  assert.ok((await availability('SL')).data.find(s => s.seat_id === passengers[0].seatId).is_available);

  const seatId = (await availability('3A')).data[0].seat_id;
  const preference = [{ name: 'Queue passenger', age: 25, seatId }];
  const blocker = await book(preference, true);
  const rac = await book(preference, true);
  const second = await book(preference, true);
  const waiting = await book(preference, true);
  assert.equal(rac.passengers[0].reservation_status, 'RAC');
  assert.equal(waiting.passengers[0].waitlist_position, 1);
  await patch(`${endpoint}/${blocker.id}/cancel`, auth);
  assert.equal((await get(`${endpoint}/${rac.id}`, auth)).data.booking_status, 'CONFIRMED');
  assert.equal((await get(`${endpoint}/${waiting.id}`, auth)).data.booking_status, 'RAC');
  await patch(`${endpoint}/${rac.id}/cancel`, auth);
  await patch(`${endpoint}/${second.id}/cancel`, auth);
  await patch(`${endpoint}/${waiting.id}/cancel`, auth);

  const route = (await get('/trains/' + train.id + '/route')).data;
  assert.equal(route.stops.length, 3);
  await backend.shutdown();
  await assert.rejects(get('/ready'), /RailwayX is unreachable/);
});
