import assert from 'node:assert/strict';
import test from 'node:test';
import { holdDeadline, isId, passengerPayload, statusLabel } from '../src/services/reservations.js';
import { watchJourney } from '../src/services/tracking.js';

test('validates passenger data while preserving age zero and normalizing name', () => {
  assert.deepEqual(passengerPayload([{ seat: { seat_id: 3 }, name: ' Alex ', age: '0', gender: '' }]),
    [{ seatId: 3, name: 'Alex', age: 0, gender: null }]);
  for (const age of ['', '-1', '121', '1.5']) {
    assert.throws(() => passengerPayload([{ seat: { seat_id: 3 }, name: 'Alex', age }]), /age/);
  }
  assert.throws(() => passengerPayload([]), /1 to 20/);
  assert.equal(isId('2147483648'), false);
  assert.equal(isId('5'), true);
  assert.equal(statusLabel('RAC'), 'RAC standby');
});

test('uses the earliest valid passenger deadline for pending bookings', () => {
  const passengers = [60, 10].map(hold => ({ seat_assignment_status: 'HELD', hold_expires_at: new Date(hold).toISOString() }));
  assert.equal(holdDeadline({ booking_status: 'PENDING', passengers }), 10);
  assert.equal(holdDeadline({ booking_status: 'CONFIRMED', passengers }), null);
});

test('resubscribes after reconnection, ignores foreign updates and removes all listeners on cleanup', () => {
  const events = new Map();
  const sent = [];
  const socket = {
    connected: true,
    on: (event, callback) => events.set(event, callback),
    timeout: () => socket,
    emit(event, payload, ack) { sent.push([event, payload]); ack?.(null, { ok: true }); },
    connect: () => events.get('connect')(),
    disconnect() { socket.connected = false; },
    removeAllListeners: () => events.clear(),
  };
  const snapshots = [];
  const cleanup = watchJourney(42, {
    connection() {}, error() {}, station() {}, snapshot: payload => snapshots.push(payload),
  }, () => socket);
  events.get('connect')();
  events.get('tracking:position')({ journeyId: 99 });
  events.get('tracking:position')({ journeyId: 42 });
  cleanup();
  assert.deepEqual(snapshots, [{ journeyId: 42 }]);
  assert.deepEqual(sent, [
    ['journey:subscribe', { journeyId: 42 }], ['journey:subscribe', { journeyId: 42 }],
    ['journey:unsubscribe', { journeyId: 42 }],
  ]);
  assert.equal(events.size, 0);
  assert.equal(socket.connected, false);
});
