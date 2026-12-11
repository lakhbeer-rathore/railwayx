const express = require("express");
const router = express.Router();

const stationsController = require("../controllers/stations.controller");

router.get("/", stationsController.getAllStations);

module.exports = router;
