const trainsService = require("../services/trains.service");
const { HttpError, parseId } = require("../http");

async function getAllTrains(req, res) {
  const data = await trainsService.getAllTrains();
  return res.json({ success: true, count: data.length, data });
}

async function getTrainById(req, res) {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, "Invalid train ID");
  const data = await trainsService.getTrainById(id);
  if (!data) throw new HttpError(404, "Train not found");
  return res.json({ success: true, data });
}

module.exports = { getAllTrains, getTrainById };
