
const trainSearchService = require("../services/trainSearch.service");

async function searchTrains(req, res) {
  try {
    const { from, to, date } = req.query;

    if (!from || !to || !date) {
      return res.status(400).json({
        success: false,
        message: "from, to and date are required",
      });
    }

    if (from === to) {
      return res.status(400).json({
        success: false,
        message: "Source and destination must be different",
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        message: "date must use YYYY-MM-DD format",
      });
    }

    const trains = await trainSearchService.searchTrains(
      from.toUpperCase(),
      to.toUpperCase(),
      date
    );

    return res.status(200).json({
      success: true,
      count: trains.length,
      data: trains,
    });
  } catch (error) {
    console.error("Error searching trains:", error.message);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = { searchTrains };
