const express = require("express");
const router = express.Router();

const bookingsController = require("../controllers/bookings.controller");

router.post("/", bookingsController.createBooking);
router.get("/pnr/:pnr", bookingsController.getBookingByPNR);
router.get("/:id", bookingsController.getBookingById);
router.patch("/:id/cancel", bookingsController.cancelBooking);
router.patch("/:id/confirm", bookingsController.confirmBooking);

module.exports = router;
