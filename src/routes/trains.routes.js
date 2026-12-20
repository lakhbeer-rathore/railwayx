const express = require("express");
const router = express.Router();

const trainsController = require("../controllers/trains.controller");

router.get("/", trainsController.getAllTrains);
router.get("/:id", trainsController.getTrainById);
router.get("/:id/route", trainsController.getRoute);

module.exports = router;
