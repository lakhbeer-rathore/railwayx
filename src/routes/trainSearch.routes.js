const express = require("express");
const router = express.Router();

const trainSearchController = require("../controllers/trainSearch.controller");

router.get("/", trainSearchController.searchTrains);

module.exports = router;
