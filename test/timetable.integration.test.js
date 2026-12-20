const assert = require("node:assert/strict");
const { test } = require("node:test");
const { normalizeRecord, reconstruct } = require("../db/timetable-csv");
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

test("ranking gives an explicit preference before filling flexible berths", () => {
  const seats = [{ id: 1, coach_id: 1, rank: 1, berth_type: "LOWER" }, { id: 2, coach_id: 1, rank: 2, berth_type: "UPPER" }];
  const result = rankBerths(seats, [{}, { berthPreference: "LOWER" }], { preferSameCoach: true, preferNearby: true });
  assert.deepEqual(result.map(seat => seat.id), [2, 1]);
});
