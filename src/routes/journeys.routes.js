
const express = require("express");
const router = express.Router();

const journeysController = require("../controllers/journeys.controller");
const { rateLimit } = require("../middleware/rateLimit");

router.get("/:journeyId/seats", rateLimit("availability"), journeysController.getJourneySeats);
router.get("/:journeyId/availability", rateLimit("availability"), journeysController.getClassAvailability);

module.exports = router;
