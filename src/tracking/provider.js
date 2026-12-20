const { prepareJourney, project, crossings } = require("./model");

function timetableProvider(settings, startedAt) {
  return {
    prepare: prepareJourney,
    snapshot: (route, now) => project(route, now, settings, startedAt),
    crossings: (route, previous, current) => crossings(route, previous, current, settings.delayMinutes),
  };
}

module.exports = { timetableProvider };
