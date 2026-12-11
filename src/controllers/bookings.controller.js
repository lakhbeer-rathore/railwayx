const bookings = require("../services/bookings.service");
const { HttpError, parseId } = require("../http");
const { parseSegment } = require("../services/segments.service");

function bookingId(req) {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, "Invalid booking ID");
  return id;
}

function readText(value, maxLength) {
  if (typeof value !== "string" || value.includes("\u0000")) return null;
  const text = value.trim();
  return text && [...text].length <= maxLength ? text : null;
}

async function createBooking(req, res) {
  const { journeyId, passengers, from, to, allowWaitlist = false } = req.body ?? {};
  if (!Number.isInteger(journeyId) || !parseId(journeyId) ||
      !Array.isArray(passengers) || passengers.length < 1 || passengers.length > 20) {
    throw new HttpError(400, "Positive journeyId and 1–20 passengers are required");
  }
  if (typeof allowWaitlist !== "boolean") throw new HttpError(400, "allowWaitlist must be a boolean");

  const validated = passengers.map(passenger => {
    const { name, age, seatId, gender } = passenger ?? {};
    const validatedName = readText(name, 100);
    const validatedGender = gender == null ? null : readText(gender, 20);
    if (!validatedName || !Number.isInteger(age) || age < 0 || age > 120 ||
        !Number.isInteger(seatId) || !parseId(seatId) ||
        (gender != null && !validatedGender)) {
      throw new HttpError(400, "Each passenger needs a valid name, age and seatId, with optional gender");
    }
    return { name: validatedName, age, seatId, gender: validatedGender };
  });
  if (new Set(validated.map(passenger => passenger.seatId)).size !== validated.length) {
    throw new HttpError(400, "Each passenger must select a different seat");
  }

  const data = await bookings.createBooking({
    userId: req.user.id, journeyId, passengers: validated,
    requestedSegment: parseSegment(from, to), allowWaitlist,
  });
  return res.status(201).json({ success: true, message: "Booking created", data });
}

async function getBookingById(req, res) {
  const data = await bookings.getBookingById(bookingId(req), req.user.id);
  if (!data) throw new HttpError(404, "Booking not found");
  return res.json({ success: true, data });
}

async function getBookingByPNR(req, res) {
  const pnr = req.params.pnr.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,20}$/.test(pnr)) throw new HttpError(400, "Invalid PNR format");
  const data = await bookings.getBookingByPNR(pnr, req.user.id);
  if (!data) throw new HttpError(404, "Booking not found");
  return res.json({ success: true, data });
}

async function cancelBooking(req, res) {
  const booking = await bookings.cancelBooking(bookingId(req), req.user.id);
  return res.json({ success: true, message: "Booking cancelled successfully", booking });
}

async function confirmBooking(req, res) {
  const data = await bookings.confirmBooking(bookingId(req), req.user.id);
  return res.json({ success: true, message: "Booking confirmed successfully", data });
}

async function listBookings(req, res) {
  const limit = parseId(req.query.limit ?? "20");
  const beforeId = parseId(req.query.beforeId);
  if (!limit || limit > 50 || (req.query.beforeId !== undefined && !beforeId)) {
    throw new HttpError(400, "Use a limit of 1–50 and an optional positive beforeId");
  }
  const rows = await bookings.listBookings(req.user.id, beforeId, limit + 1);
  const data = rows.slice(0, limit);
  const nextBeforeId = rows.length > limit ? data.at(-1).id : null;
  return res.json({ success: true, data, nextBeforeId });
}

module.exports = { createBooking, getBookingById, getBookingByPNR, cancelBooking, confirmBooking, listBookings };
