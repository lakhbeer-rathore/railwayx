const stationsService = require("../services/stations.service");

async function getAllStations(req, res) {
  const data = await stationsService.getAllStations();
  return res.json({ success: true, count: data.length, data });
}

module.exports = { getAllStations };
