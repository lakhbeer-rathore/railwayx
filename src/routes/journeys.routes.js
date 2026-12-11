
const express = require("express");
const router = express.Router();

const journeysController = require("../controllers/journeys.controller");
const { rateLimit } = require("../middleware/rateLimit");

router.get("/:journeyId/seats", rateLimit("availability"), journeysController.getJourneySeats);

module.exports = router;
