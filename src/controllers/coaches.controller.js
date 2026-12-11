
const coachesService = require("../services/coaches.service");

async function getCoachesByTrainId(req, res) {
  try {
    const trainId = Number(req.params.trainId);

    if (!Number.isInteger(trainId) || trainId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid train ID",
      });
    }

    const coaches = await coachesService.getCoachesByTrainId(trainId);

    return res.status(200).json({
      success: true,
      count: coaches.length,
      data: coaches,
    });
  } catch (error) {
    console.error("Error fetching coaches:", error.message);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = { getCoachesByTrainId };
