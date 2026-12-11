const seatsService = require("../services/seats.service");

async function getSeatsByTrainAndCoach(req, res) {
  try {
    const trainId = Number(req.params.trainId);
    const coachId = Number(req.params.coachId);

    if (
      !Number.isInteger(trainId) || trainId <= 0 ||
      !Number.isInteger(coachId) || coachId <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid train ID or coach ID",
      });
    }

    const seats = await seatsService.getSeatsByTrainAndCoach(
      trainId,
      coachId
    );

    return res.status(200).json({
      success: true,
      count: seats.length,
      data: seats,
    });
  } catch (error) {
    console.error("Error fetching seats:", error.message);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = { getSeatsByTrainAndCoach };


// async function getSeatsByCoachId(req, res) {
//   try {
//     const coachId = Number(req.params.coachId);

//     if (!Number.isInteger(coachId) || coachId <= 0) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid coach ID",
//       });
//     }

//     const seats = await seatsService.getSeatsByCoachId(coachId);

//     return res.status(200).json({
//       success: true,
//       count: seats.length,
//       data: seats,
//     });
//   } catch (error) {
//     console.error("Error fetching seats:", error.message);

//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//     });
//   }
// }

// module.exports = { getSeatsByCoachId };