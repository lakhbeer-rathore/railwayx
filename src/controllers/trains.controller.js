const trainsService = require("../services/trains.service");
const { HttpError, parseId } = require("../http");
const { catalogPage, pageResult } = require("../catalogPage");

async function getAllTrains(req, res) {
  const page = catalogPage(req.query);
  const rows = await trainsService.getAllTrains(page.limit + 1, page.offset);
  return res.json(pageResult(rows, page));
}

async function getTrainById(req, res) {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, "Invalid train ID");
  const data = await trainsService.getTrainById(id);
  if (!data) throw new HttpError(404, "Train not found");
  return res.json({ success: true, data });
}

async function getRoute(req, res) {
  const id = parseId(req.params.id);
  if (!id) throw new HttpError(400, "Invalid train ID");
  const data = await trainsService.getRoute(id);
  if (!data) throw new HttpError(404, "Train not found");
  return res.json({ success: true, data });
}

module.exports = { getAllTrains, getTrainById, getRoute };
