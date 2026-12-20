const assert = require("node:assert/strict");
const { test } = require("node:test");
const { normalizeRecord, reconstruct } = require("../db/timetable-csv");
const { timetableProvider } = require("../src/tracking/provider");
const { rankBerths } = require("../src/services/berthAllocation.service");

const record = ["00107","Demo","1","SWV","Sawantwadi","00:00:00","23:30:00","0","SWV","Sawantwadi","MAO","Madgaon"];

test("CSV validates malformed records and preserves a leading-zero train number", () => {
  const first = normalizeRecord(record);
  assert.equal(first.number, "00107");
  assert.equal(normalizeRecord(record.slice(0, -1)).reason, "wrong_column_count");
  assert.equal(normalizeRecord(record.map((value,index) => index === 5 ? "25:11:00" : value)).reason, "invalid_time");
  const second = { ...first.row, seq: 2, station: "MAO", distance: 80, arrival: "00:30:00" };
  assert.equal(reconstruct([first.row, second]).stops[1].arrivalDay, 1);
  assert.ok(reconstruct([first.row, { ...second, seq: 3 }]).reasons.includes("invalid_route_sequence"));
  assert.ok(reconstruct([first.row, { ...second, station: "SWV" }]).reasons.includes("repeated_station"));
});

test("historical timetable provider derives speed from route distance and omits coordinates", () => {
  const provider = timetableProvider({ mode: "demo", timeScale: 1, demoLeadMs: 0, delayMinutes: 0 }, 0);
  const route = provider.prepare({
    id: 1, journeyDate: "2030-01-01", referenceNumber: "00107", status: "SCHEDULED",
    stops: [
      { station_id: 1, code: "SWV", name: "Sawantwadi", sequence: 1, departure_time: "23:30:00", departure_day: 0, arrival_time: null, distance_km: 0 },
      { station_id: 2, code: "MAO", name: "Madgaon", sequence: 2, arrival_time: "00:30:00", arrival_day: 1, departure_time: null, distance_km: 80 },
    ],
  });
  const { snapshot } = provider.snapshot(route, 1800000);
  assert.equal(snapshot.latitude, null);
  assert.equal(snapshot.longitude, null);
  assert.equal(snapshot.speedKmh, 80);
  assert.equal(snapshot.progressPercent, 50);
  assert.equal(snapshot.distanceTravelledKm, 40);
});

test("ranking gives an explicit preference before filling flexible berths", () => {
  const seats = [{ id: 1, coach_id: 1, rank: 1, berth_type: "LOWER" }, { id: 2, coach_id: 1, rank: 2, berth_type: "UPPER" }];
  const result = rankBerths(seats, [{}, { berthPreference: "LOWER" }], { preferSameCoach: true, preferNearby: true });
  assert.deepEqual(result.map(seat => seat.id), [2, 1]);
});
