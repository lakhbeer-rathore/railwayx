const express = require("express");
const router = express.Router();

const seatsController = require("../controllers/seats.controller");

router.get(
  "/train/:trainId/coach/:coachId",
  seatsController.getSeatsByTrainAndCoach
);

module.exports = router;



// const express = require("express");
// const router = express.Router();

// const seatsController = require("../controllers/seats.controller");

// router.get("/coach/:coachId", seatsController.getSeatsByCoachId);

// module.exports = router;