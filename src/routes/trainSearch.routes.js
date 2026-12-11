const express = require("express");
const router = express.Router();

const trainSearchController = require("../controllers/trainSearch.controller");
const { rateLimit } = require("../middleware/rateLimit");

router.get("/", rateLimit("search"), trainSearchController.searchTrains);

module.exports = router;
