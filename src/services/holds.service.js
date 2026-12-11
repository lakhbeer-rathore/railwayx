const { inTransaction } = require("../db/transaction");
const { promoteReservations } = require("./reservationQueue.service");
const { logger, safeErrorCode } = require("../observability/logger");
const { integer } = require("../config/env");
const metrics = require("../observability/metrics");

const holdSeconds = integer("SEAT_HOLD_SECONDS", 600, 1, 86400);
const sweepMilliseconds = integer("SEAT_EXPIRY_SWEEP_MS", 5000, 1, 300000);

async function expireNextJourney() {
  return inTransaction(async client => {
    const journey = await client.query(`
      SELECT j.id FROM train_journeys j
      WHERE j.id IN (
        SELECT bp.journey_id FROM booking_passengers bp
        JOIN bookings b ON b.id = bp.booking_id
        WHERE b.booking_status = 'PENDING' AND bp.seat_assignment_status = 'HELD'
          AND bp.hold_expires_at <= statement_timestamp()
      )
      ORDER BY j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED
    `);
    if (!journey.rowCount) return null;
    const journeyId = journey.rows[0].id;

    const expired = await client.query(`
      WITH due AS (
        SELECT b.id FROM bookings b
        WHERE b.journey_id = $1 AND b.booking_status = 'PENDING'
          AND EXISTS (
            SELECT 1 FROM booking_passengers bp WHERE bp.booking_id = b.id
              AND bp.seat_assignment_status = 'HELD' AND bp.hold_expires_at <= statement_timestamp()
          )
        ORDER BY b.id LIMIT 100 FOR UPDATE OF b
      )
      UPDATE bookings b SET booking_status = 'EXPIRED'
      FROM due WHERE b.id = due.id RETURNING b.id
    `, [journeyId]);
    const ids = expired.rows.map(row => row.id);
    await client.query(`
      UPDATE booking_passengers SET seat_assignment_status = 'RELEASED'
      WHERE booking_id = ANY($1::integer[]) AND seat_assignment_status IN ('HELD', 'CONFIRMED')
    `, [ids]);
    if (ids.length) await promoteReservations(client, journeyId);
    return ids.length;
  });
}

async function expireHolds() {
  let expired = 0;
  for (let batch = 0; batch < 20; batch++) {
    const count = await expireNextJourney();
    if (count === null) break;
    expired += count;
    metrics.expiredHolds += count;
  }
  return expired;
}

function startExpiryWorker(intervalMs = sweepMilliseconds) {
  let stopped = false;
  let timer;
  let running;
  function schedule() {
    timer = setTimeout(() => { running = tick(); }, intervalMs).unref();
  }
  async function tick() {
    try {
      const expired = await expireHolds();
      if (expired) logger.info({ event: "holds.expired", expired }, "Expired booking holds released");
    } catch (error) {
      metrics.expiryFailures++;
      logger.error({ event: "holds.failed", causeCode: safeErrorCode(error) }, "Seat expiry sweep failed");
    } finally {
      if (!stopped) schedule();
    }
  }
  schedule();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}

module.exports = { holdSeconds, expireHolds, startExpiryWorker };
