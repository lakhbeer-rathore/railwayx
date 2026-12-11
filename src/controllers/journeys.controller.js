const journeys = require("../services/journeys.service");
const { HttpError, parseId } = require("../http");

async function getJourneySeats(req, res) {
  const journeyId = parseId(req.params.journeyId);
  const { coachId: coachQuery, coachClass: classQuery } = req.query;
  const coachId = parseId(coachQuery);
  const coachClass = typeof classQuery === "string" ? classQuery.trim().toUpperCase() : "";
  const validClass = /^[A-Z0-9][A-Z0-9 _-]{0,19}$/.test(coachClass);
  if (!journeyId || (coachQuery === undefined ? !validClass : !coachId || classQuery !== undefined)) {
    throw new HttpError(400, "A valid journeyId and exactly one of coachId or coachClass are required");
  }

  const data = await journeys.getJourneySeats(journeyId, coachId, coachId ? null : coachClass);
  return res.json({
    success: true, journeyId, ...(coachId ? { coachId } : { coachClass }), count: data.length, data,
  });
}

module.exports = { getJourneySeats };
