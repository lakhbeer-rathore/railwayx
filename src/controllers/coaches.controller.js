const coachesService = require("../services/coaches.service");
const { HttpError, parseId } = require("../http");

async function getCoachesByTrainId(req, res) {
  const trainId = parseId(req.params.trainId);
  if (!trainId) throw new HttpError(400, "Invalid train ID");
  const data = await coachesService.getCoachesByTrainId(trainId);
  return res.json({ success: true, count: data.length, data });
}

module.exports = { getCoachesByTrainId };
