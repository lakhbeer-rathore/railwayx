const { createHash } = require("node:crypto");
const { HttpError } = require("../http");

const minute = 60000;
const hour = 60 * minute;
const day = 24 * hour;

function coordinates(stationId) {
  const hash = createHash("sha256").update(String(stationId)).digest();
  return { latitude: 22 + hash.readUInt16BE(0) / 65535, longitude: 75 + hash.readUInt16BE(2) / 65535 };
}

function atTime(base, value, offset) {
  if (value === null) return null;
  const [h, m, s] = value.split(":").map(Number);
  return base + (offset ?? 0) * day + h * hour + m * minute + s * 1000;
}

function prepareJourney(journey) {
  const base = Date.parse(`${journey.journeyDate}T00:00:00+05:30`);
  const stops = journey.stops.map((row, index) => {
    const arrival = atTime(base, row.arrival_time, row.arrival_day);
    const departure = atTime(base, row.departure_time, row.departure_day);
    return {
      station: { id: row.station_id, code: row.code, name: row.name, sequence: row.sequence },
      ...(journey.referenceNumber ? { latitude: null, longitude: null } : coordinates(row.station_id)),
      distanceKm: row.distance_km ?? null,
      arrival: index === 0 ? null : arrival ?? (index === journey.stops.length - 1 ? null : departure),
      departure: index === journey.stops.length - 1 ? null : departure ?? (index === 0 ? null : arrival),
    };
  });

  if (!Number.isFinite(base) || stops.length < 2 || stops.some((stop, index) => {
    if (index > 0 && (stop.arrival === null || stop.arrival < stops[index - 1].departure ||
        (!journey.referenceNumber && stop.arrival === stops[index - 1].departure))) return true;
    if (index < stops.length - 1 && (stop.departure === null ||
        (stop.arrival !== null && stop.departure < stop.arrival))) return true;
    return false;
  })) {
    throw new HttpError(422, "Journey lacks an ordered tracking timetable", "TRACKING_TIMETABLE_UNAVAILABLE");
  }

  return { ...journey, stops, start: stops[0].departure, end: stops.at(-1).arrival };
}

function distanceKm(first, last) {
  const rad = degrees => degrees * Math.PI / 180;
  const a = Math.sin(rad(last.latitude - first.latitude) / 2) ** 2 +
    Math.cos(rad(first.latitude)) * Math.cos(rad(last.latitude)) *
    Math.sin(rad(last.longitude - first.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

const terminal = status => status === "COMPLETED" || status === "CANCELLED";
const iso = ms => new Date(ms).toISOString();
const round = (value, factor) => Math.round(value * factor) / factor;

function project(route, now, settings, startedAt) {
  const delay = settings.delayMinutes * minute;
  const anchor = settings.mode === "demo" ? startedAt + settings.demoLeadMs : route.start;
  const elapsed = now - anchor;
  let simulated = route.start + (settings.mode === "timetable" && elapsed < 0 ? elapsed : elapsed * settings.timeScale);
  if (route.status === "COMPLETED") simulated = route.end + delay;
  if (route.status === "CANCELLED") simulated = route.start - 1;
  const completed = simulated >= route.end + delay;
  simulated = Math.min(simulated, route.end + delay);

  let index = 0;
  while (index < route.stops.length - 1 && simulated >= route.stops[index + 1].arrival + delay) index++;
  const current = route.stops[index];
  const next = route.stops[index + 1];
  let movementStatus = completed ? "COMPLETED" : simulated < route.start + delay ? "SCHEDULED"
    : simulated < current.departure + delay ? "AT_STATION" : "MOVING";

  let fraction = 0;
  let speedKmh = 0;
  const historical = Boolean(route.referenceNumber);
  if (next && movementStatus === "MOVING") {
    const duration = next.arrival - current.departure;
    fraction = (simulated - current.departure - delay) / duration;
    const legKm = historical ? next.distanceKm - current.distanceKm : distanceKm(current, next);
    speedKmh = duration > 0 ? round(legKm / (duration / hour), 10) : 0;
  }

  if (route.status === "CANCELLED") {
    movementStatus = "CANCELLED";
    speedKmh = 0;
  }
  const scheduled = terminal(movementStatus) ? null : next?.arrival ?? null;
  const estimated = scheduled === null ? null : scheduled + delay;
  const travelled = historical ? current.distanceKm + fraction * ((next?.distanceKm ?? current.distanceKm) - current.distanceKm) : null;
  const total = route.stops.at(-1).distanceKm;
  const snapshot = {
    journeyId: route.id,
    simulated: true,
    movementStatus,
    source: historical ? "HISTORICAL_TIMETABLE" : "DEMO_TIMETABLE",
    clockMode: settings.mode,
    latitude: historical ? null : round(current.latitude + (next ? (next.latitude - current.latitude) * fraction : 0), 100000),
    longitude: historical ? null : round(current.longitude + (next ? (next.longitude - current.longitude) * fraction : 0), 100000),
    distanceTravelledKm: travelled === null ? null : round(travelled, 10),
    speedKmh,
    lastStation: current.station,
    nextStation: terminal(movementStatus) ? null : next?.station ?? null,
    scheduledArrivalAt: scheduled === null ? null : iso(scheduled),
    estimatedArrivalAt: estimated === null ? null : iso(estimated),
    etaSeconds: estimated === null ? null : Math.max(0, Math.ceil((anchor + (estimated - route.start) / settings.timeScale - now) / 1000)),
    delayMinutes: settings.delayMinutes,
    progressPercent: round((historical && total > 0 ? travelled / total : (index + fraction) / (route.stops.length - 1)) * 100, 100),
    simulatedAt: iso(simulated),
    timestamp: iso(now),
  };
  return { snapshot, simulated };
}

function crossings(route, previous, current, delayMinutes) {
  const delay = delayMinutes * minute;
  const events = [];
  for (const stop of route.stops) {
    for (const [kind, time] of [["arrival", stop.arrival], ["departure", stop.departure]]) {
      if (time !== null && time + delay > previous && time + delay <= current) {
        events.push({ kind, station: stop.station, simulatedAt: iso(time + delay), journeyId: route.id, simulated: true });
      }
    }
  }
  return events;
}

module.exports = { prepareJourney, project, crossings, terminal };
