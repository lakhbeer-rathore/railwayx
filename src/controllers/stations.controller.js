
const stationsService = require("../services/stations.service");

async function getAllStations(req, res) {
  try {
    const stations = await stationsService.getAllStations();

    res.status(200).json({
      success: true,
      count: stations.length,
      data: stations,
    });
  } catch (error) {
    console.error("Error fetching stations:", error.message);

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = { getAllStations };
