const { randomUUID } = require("node:crypto");
const pool = require("../db/db");
const { logger, safeErrorCode } = require("../observability/logger");
const { getBookingById } = require("../services/bookings.service");
const { renderTicket,ticketFilename } = require("../tickets/pdf");
const { sendMail } = require("./transport");

const maxAttempts = 5;
const labels = {
  BOOKING_CONFIRMED:"Reservation updated",
  CANCELLATION_PARTIAL:"Passenger cancellation",
  CANCELLATION_FULL:"Reservation cancelled",
  RAC_PROMOTION:"Promoted to RAC",
  BERTH_PROMOTION:"Berth allocated",
};

async function claim() {
  await pool.query(`UPDATE booking_mail_outbox SET state='FAILED', lease_id=NULL,lease_until=NULL,finished_at=clock_timestamp()
    WHERE state='SENDING' AND attempts=$1 AND lease_until<=clock_timestamp()`, [maxAttempts]);
  const { rows } = await pool.query(`
    WITH next AS (
      SELECT id FROM booking_mail_outbox
      WHERE attempts<$2 AND ((state='PENDING' AND next_attempt_at<=clock_timestamp()) OR
        (state='SENDING' AND lease_until<=clock_timestamp()))
      ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE booking_mail_outbox o SET state='SENDING', attempts=attempts+1,
      lease_id=$1,lease_until=clock_timestamp()+interval '2 minutes'
    FROM next WHERE o.id=next.id RETURNING o.*
  `, [randomUUID(),maxAttempts]);
  return rows[0];
}

async function bookingMessage(event) {
  const { rows:[recipient] } = await pool.query(`SELECT u.id,u.email FROM bookings b
    JOIN users u ON u.id=b.user_id WHERE b.id=$1 AND u.email_verified_at IS NOT NULL AND u.login_enabled`, [event.booking_id]);
  if (!recipient) return null;
  const booking = await getBookingById(event.booking_id,recipient.id);
  if (!booking) return null;
  const { train,segment } = booking;
  const cancelled = event.kind.startsWith("CANCELLATION");
  const selected = booking.passengers.filter(p => event.passenger_ids.includes(p.passenger_id));
  const refund = selected.reduce((sum,p) => sum + (p.cancellation?.refund_paise || 0),0);
  const current = booking.passengers.map(p => p.name + ": " + p.reservation_status).join("\n");
  const action = cancelled
    ? "Cancelled in this request: " + selected.map(p => p.name).join(", ") + "\nSimulated refund for this request: INR " + (refund / 100).toFixed(2) + "\n"
    : "";
  return {
    to:recipient.email,subject:"RailwayX - " + labels[event.kind] + " - " + booking.pnr,
    text:`PNR ${booking.pnr}\n${train.number} ${train.name}\n${segment.from} to ${segment.to} on ${train.boarding_date}\n${action}Current passenger status:\n${current}\nOriginal simulated fare: INR ${(booking.fare.original_paise / 100).toFixed(2)}\n\nDEMONSTRATION TICKET — NOT VALID FOR TRAVEL`,
    attachments:booking.booking_status === "PENDING" ? [] : [{
      filename:ticketFilename(booking.pnr),content:await renderTicket(booking),contentType:"application/pdf",
    }],
  };
}

async function deliverNext() {
  const event = await claim();
  if (!event) return false;
  let failure;
  try {
    const message = await bookingMessage(event);
    if (message) await sendMail(message);
    else failure = "MAIL_RECIPIENT_UNAVAILABLE";
  } catch (error) {
    failure = safeErrorCode(error);
  }
  if (!failure) {
    await pool.query(`UPDATE booking_mail_outbox SET state='SENT',lease_id=NULL,lease_until=NULL,finished_at=clock_timestamp()
      WHERE id=$1 AND lease_id=$2`, [event.id,event.lease_id]);
  } else {
    const finished = event.attempts >= maxAttempts || failure === "MAIL_RECIPIENT_UNAVAILABLE";
    await pool.query(`UPDATE booking_mail_outbox SET state=CASE WHEN $3 THEN 'FAILED' ELSE 'PENDING' END,
      lease_id=NULL,lease_until=NULL,next_attempt_at=clock_timestamp()+$4*interval '1 second',
      finished_at=CASE WHEN $3 THEN clock_timestamp() END WHERE id=$1 AND lease_id=$2`,
    [event.id,event.lease_id,finished,15 * 2 ** (event.attempts - 1)]);
    logger.warn({ event:"booking_mail.delivery_failed",attempt:event.attempts,causeCode:failure },"Booking email delivery failed");
  }
  return true;
}

async function prune() {
  await pool.query(`DELETE FROM auth_challenges WHERE id IN (
    SELECT id FROM auth_challenges WHERE expires_at < clock_timestamp()-interval '1 hour' LIMIT 1000)`);
  await pool.query(`DELETE FROM auth_sessions WHERE id IN (
    SELECT id FROM auth_sessions WHERE expires_at<clock_timestamp() LIMIT 1000)`);
  await pool.query(`DELETE FROM auth_reset_grants WHERE token_hash IN (
    SELECT token_hash FROM auth_reset_grants WHERE expires_at<clock_timestamp() LIMIT 1000)`);
  await pool.query(`DELETE FROM booking_mail_outbox WHERE id IN (
    SELECT id FROM booking_mail_outbox WHERE finished_at<clock_timestamp()-interval '14 days' LIMIT 1000)`);
}

function startMailWorker() {
  const delivers = (process.env.MAIL_TRANSPORT === "local" && process.env.NODE_ENV !== "production")
    || ((process.env.MAIL_TRANSPORT || "smtp") === "smtp" && process.env.SMTP_HOST && process.env.MAIL_FROM);
  let stopped = false;
  let timer,running;
  let nextCleanup = Date.now() + 60000;
  function schedule() {
    timer = setTimeout(() => { running = tick(); }, delivers ? 2500 : 60000).unref();
  }
  async function tick() {
    try {
      if (Date.now() >= nextCleanup) {
        await prune();
        nextCleanup = Date.now() + 60000;
      }
      if (delivers && !stopped) await deliverNext();
    } catch (error) {
      logger.warn({ event:"booking_mail.worker_failed",causeCode:safeErrorCode(error) },"Mail worker cycle failed");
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

module.exports = { deliverNext,startMailWorker };
