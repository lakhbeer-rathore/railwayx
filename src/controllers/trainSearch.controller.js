const trainSearchService = require("../services/trainSearch.service");
const { HttpError } = require("../http");
const { stationCode } = require("../services/segments.service");

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

async function searchTrains(req, res) {
  const from = stationCode(req.query.from);
  const to = stationCode(req.query.to);
  const { date, dateKind, includeReference } = req.query;
  if (!from || !to) throw new HttpError(400, "Valid from and to station codes are required");
  if (from === to) throw new HttpError(400, "Source and destination must be different");
  if (!validDate(date)) throw new HttpError(400, "date must be a valid calendar date in YYYY-MM-DD format");

  if ((dateKind !== undefined && !["boarding", "origin"].includes(dateKind)) ||
      (includeReference !== undefined && !["true", "false"].includes(includeReference))) {
    throw new HttpError(400, "Invalid search mode");
  }
  const data = dateKind !== undefined || includeReference !== undefined
    ? await trainSearchService.searchTimetable(from, to, date, dateKind === "boarding", includeReference === "true")
    : await trainSearchService.searchTrains(from, to, date);
  return res.json({ success: true, count: data.length, data });
}

module.exports = { searchTrains };
