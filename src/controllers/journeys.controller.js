
const journeysService = require("../services/journeys.service");

async function getJourneySeats(req, res) {
  try {
    const journeyId = Number(req.params.journeyId);
    const coachId = Number(req.query.coachId);

    if (
      !Number.isInteger(journeyId) || journeyId <= 0 ||
      !Number.isInteger(coachId) || coachId <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid journeyId and coachId are required",
      });
    }

    const seats = await journeysService.getJourneySeats(
      journeyId,
      coachId
    );

    return res.status(200).json({
      success: true,
      journeyId,
      coachId,
      count: seats.length,
      data: seats,
    });
  } catch (error) {
    console.error("Error fetching journey seats:", error.message);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = { getJourneySeats };
