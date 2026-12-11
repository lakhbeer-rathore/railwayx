const trainsService = require("../services/trains.service");

async function getAllTrains(req, res) {
  try {
    const trains = await trainsService.getAllTrains();

    res.status(200).json({
      success: true,
      count: trains.length,
      data: trains,
    });
  } catch (error) {
    console.error("Error fetching trains:", error.message);

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

async function getTrainById(req, res) {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid train ID",
      });
    }

    const train = await trainsService.getTrainById(id);

    if (!train) {
      return res.status(404).json({
        success: false,
        message: "Train not found",
      });
    }

    res.status(200).json({
      success: true,
      data: train,
    });
  } catch (error) {
    console.error("Error fetching train:", error.message);

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = { getAllTrains, getTrainById };