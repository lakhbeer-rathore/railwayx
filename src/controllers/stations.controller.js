const stationsService = require("../services/stations.service");
const { catalogPage, pageResult } = require("../catalogPage");

async function getAllStations(req, res) {
  const page = catalogPage(req.query);
  const rows = await stationsService.getAllStations(page.limit + 1, page.offset);
  return res.json(pageResult(rows, page));
}

module.exports = { getAllStations };
