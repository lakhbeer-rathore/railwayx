const express = require("express");
const router = express.Router();

const coachesController = require("../controllers/coaches.controller");

router.get("/:trainId", coachesController.getCoachesByTrainId);

module.exports = router;
