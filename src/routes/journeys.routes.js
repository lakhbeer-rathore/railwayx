
const express = require("express");
const router = express.Router();

const journeysController = require("../controllers/journeys.controller");

router.get("/:journeyId/seats", journeysController.getJourneySeats);

module.exports = router;
