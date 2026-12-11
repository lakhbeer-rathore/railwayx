
const bookingsService = require("../services/bookings.service");

async function createBooking(req, res) {
  try {
    const { userId, journeyId, passengers } = req.body;

    if (
      !Number.isInteger(userId) ||
      !Number.isInteger(journeyId) ||
      !Array.isArray(passengers) ||
      passengers.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "userId, journeyId and a non-empty passengers array are required",
      });
    }

    for (const passenger of passengers) {
      if (
        typeof passenger.name !== "string" ||
        !passenger.name.trim() ||
        !Number.isInteger(passenger.age) ||
        passenger.age < 0 ||
        passenger.age > 120 ||
        (passenger.seatId != null &&
          (!Number.isInteger(passenger.seatId) || passenger.seatId <= 0))
      ) {
        return res.status(400).json({
          success: false,
          message: "Each passenger needs a name and valid age; seatId must be a positive integer when provided",
        });
      }
    }

    const booking = await bookingsService.createBooking({
      userId,
      journeyId,
      passengers,
    });

    return res.status(201).json({
      success: true,
      message: "Booking created",
      data: booking,
    });
  } catch (error) {
    console.error("Booking error:", error.message);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : "Internal server error",
    });
  }
}


async function getBookingById(req, res) {
  try {
    const bookingId = Number(req.params.id);

    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const booking = await bookingsService.getBookingById(bookingId);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: booking,
    });
  } catch (error) {
    console.error("Error fetching booking:", error.message);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}


async function getBookingByPNR(req, res) {
  try {
    const pnr = req.params.pnr.trim().toUpperCase();

    if (!/^[A-Z0-9]{6,20}$/.test(pnr)) {
      return res.status(400).json({
        success: false,
        message: "Invalid PNR format",
      });
    }

    const booking = await bookingsService.getBookingByPNR(pnr);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: booking,
    });
  } catch (error) {
    console.error("Error looking up PNR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

async function cancelBooking(req, res, next) {
  try {
    const bookingId = Number(req.params.id);

    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const booking = await bookingsService.cancelBooking(bookingId);

    return res.status(200).json({
      success: true,
      message: "Booking cancelled successfully",
      booking,
    });
  } catch (error) {
    next(error);
  }
}

async function confirmBooking(req, res) {
  try {
    const bookingId = Number(req.params.id);

    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const booking = await bookingsService.confirmBooking(bookingId);

    return res.status(200).json({
      success: true,
      message: "Booking confirmed successfully",
      data: booking,
    });
  } catch (error) {
    console.error("Booking confirmation error:", error.message);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : "Internal server error",
    });
  }
}

module.exports = { createBooking, getBookingById, getBookingByPNR, cancelBooking, confirmBooking };
