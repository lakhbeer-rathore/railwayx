const journeys = require("../services/journeys.service");
const { HttpError, parseId } = require("../http");
const { parseSegment } = require("../services/segments.service");
const { farePerPassengerPaise } = require("../services/fare");

async function getJourneySeats(req, res) {
  const journeyId = parseId(req.params.journeyId);
  const { coachId: coachQuery, coachClass: classQuery } = req.query;
  const coachId = parseId(coachQuery);
  const coachClass = typeof classQuery === "string" ? classQuery.trim().toUpperCase() : "";
  const validClass = /^[A-Z0-9][A-Z0-9 _-]{0,19}$/.test(coachClass);
  if (!journeyId || (coachQuery === undefined ? !validClass : !coachId || classQuery !== undefined)) {
    throw new HttpError(400, "A valid journeyId and exactly one of coachId or coachClass are required");
  }

  const { seats: data, segment } = await journeys.getJourneySeats(
    journeyId, coachId, coachId ? null : coachClass, parseSegment(req.query.from, req.query.to)
  );
  return res.json({
    success: true, journeyId, ...(coachId ? { coachId } : { coachClass }), segment, count: data.length, data, farePerPassengerPaise,
  });
}

async function getClassAvailability(req, res) {
  const journeyId = parseId(req.params.journeyId);
  if (!journeyId) throw new HttpError(400, "Supply a valid journey ID");
  const data = await journeys.getClassAvailability(journeyId, parseSegment(req.query.from, req.query.to));
  return res.json({ success: true, journeyId, ...data });
}

module.exports = { getJourneySeats, getClassAvailability };
