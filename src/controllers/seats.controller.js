const seatsService = require("../services/seats.service");
const { HttpError, parseId } = require("../http");

async function getSeatsByTrainAndCoach(req, res) {
  const trainId = parseId(req.params.trainId);
  const coachId = parseId(req.params.coachId);
  if (!trainId || !coachId) throw new HttpError(400, "Invalid train ID or coach ID");
  const data = await seatsService.getSeatsByTrainAndCoach(trainId, coachId);
  return res.json({ success: true, count: data.length, data });
}

module.exports = { getSeatsByTrainAndCoach };
