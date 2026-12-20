const express = require("express");
const { HttpError, parseId } = require("../http");

const router = express.Router();
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

async function read(req) {
  const id = parseId(req.params.journeyId);
  if (!id) throw new HttpError(400, "Supply a positive journeyId", "INVALID_JOURNEY");
  if (!req.app.locals.tracker) throw new HttpError(503, "Tracking is unavailable", "TRACKING_UNAVAILABLE");
  return req.app.locals.tracker.read(id);
}

router.get("/:journeyId", async (req, res) => {
  const { snapshot } = await read(req);
  res.json({ success: true, data: snapshot });
});

router.get("/:journeyId/progress", async (req, res) => {
  const { route, snapshot } = await read(req);
  const { journeyId, simulated, source, clockMode, movementStatus, progressPercent, lastStation } = snapshot;
  const stopped = movementStatus === "AT_STATION" || movementStatus === "SCHEDULED";
  const stops = route.stops.map(({ station, latitude, longitude, arrival, departure, distanceKm }) => ({
    ...station, latitude, longitude, distanceKm,
    scheduledArrivalAt: arrival === null ? null : new Date(arrival).toISOString(),
    scheduledDepartureAt: departure === null ? null : new Date(departure).toISOString(),
    progressStatus: station.sequence < lastStation.sequence || movementStatus === "COMPLETED" ? "PASSED"
      : station.sequence > lastStation.sequence ? "UPCOMING" : stopped ? "AT_STATION" : "LAST_REPORTED",
  }));
  res.json({ success: true, data: { journeyId, simulated, source, clockMode, movementStatus, progressPercent, stops } });
});

router.get("/:journeyId/eta", async (req, res) => {
  const { snapshot } = await read(req);
  const { journeyId, simulated, source, clockMode, movementStatus, nextStation, scheduledArrivalAt, estimatedArrivalAt,
    etaSeconds, delayMinutes, simulatedAt, timestamp } = snapshot;
  res.json({ success: true, data: { journeyId, simulated, source, clockMode, movementStatus, nextStation,
    scheduledArrivalAt, estimatedArrivalAt, etaSeconds, delayMinutes, simulatedAt, timestamp } });
});

module.exports = router;
