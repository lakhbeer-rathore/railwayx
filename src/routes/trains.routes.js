const express = require("express");
const router = express.Router();

const trainsController = require("../controllers/trains.controller");

router.get("/", trainsController.getAllTrains);
router.get("/:id", trainsController.getTrainById);

module.exports = router;