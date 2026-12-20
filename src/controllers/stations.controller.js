const stationsService = require("../services/stations.service");
const { catalogPage, pageResult } = require("../catalogPage");
const { HttpError } = require("../http");

async function getAllStations(req, res) {
  const page = catalogPage(req.query);
  const { q = "" } = req.query;
  if (typeof q !== "string" || q.length > 80) throw new HttpError(400, "Station query must be at most 80 characters");
  const rows = await stationsService.getAllStations(page.limit + 1, page.offset, q.trim());
  return res.json(pageResult(rows, page));
}

module.exports = { getAllStations };
