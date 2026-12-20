const headers = [
  "train no", "train name", "seq", "station code", "station name", "arrival time",
  "departure time", "distance", "source station", "source station name",
  "destination station", "destination station name",
];

const integer = value => /^\d+$/.test(value) && Number(value) <= 2147483647;
const code = value => /^[A-Z0-9]{1,10}$/.test(value);
const text = value => value.trim().replace(/\s+/g, " ");
const timetableTime = value => /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value);

function normalizeRecord(record) {
  const values = record.map(text);
  const number = /^\d{1,8}$/.test(values[0] || "") && Number(values[0]) > 0 ? values[0] : null;
  const invalid = reason => ({ number, reason });
  if (values.length !== headers.length) return invalid("wrong_column_count");
  const [, name, sequence, rawCode, stationName, arrival, departure, distance, rawFrom, , rawTo] = values;
  const [station, from, to] = [rawCode, rawFrom, rawTo].map(value => value.toUpperCase());
  if (!number) return invalid("invalid_train_number");
  if (!name || name.length > 150 || !stationName || stationName.length > 100) return invalid("invalid_name");
  if (!integer(sequence) || !Number(sequence)) return invalid("invalid_sequence");
  if (![station, from, to].every(code)) return invalid("invalid_station_code");
  if (![arrival, departure].every(timetableTime)) return invalid("invalid_time");
  if (!integer(distance)) return invalid("invalid_distance");
  return { number, row: { seq: Number(sequence), name, station, stationName, arrival, departure,
    distance: Number(distance), from, to } };
}

function reconstruct(rows) {
  const first = rows[0];
  const last = rows.at(-1);
  const reasons = [];
  if (rows.length < 2 || rows.some((row, index) => row.seq !== index + 1)) reasons.push("invalid_route_sequence");
  if (rows.some(row => row.name.toUpperCase() !== first.name.toUpperCase())) reasons.push("inconsistent_train_name");
  if (rows.some(row => row.from !== first.from || row.to !== first.to) ||
      first.station !== first.from || last.station !== first.to) reasons.push("inconsistent_endpoints");
  if (new Set(rows.map(row => row.station)).size !== rows.length) reasons.push("repeated_station");
  if (first.distance !== 0 || rows.some((row, index) => index && row.distance < rows[index - 1].distance)) {
    reasons.push("inconsistent_distance");
  }
  if (reasons.length) return { reasons };

  let day = 0;
  let previous = "";
  function offset(clock) {
    if (clock < previous) day++;
    previous = clock;
    return day;
  }
  const stops = rows.map((row, index) => ({
    ...row,
    arrivalDay: index === 0 ? 0 : offset(row.arrival),
    departureDay: index === rows.length - 1 ? day : offset(row.departure),
    arrival: index === 0 ? null : row.arrival,
    departure: index === rows.length - 1 ? null : row.departure,
  }));
  return { stops, overnight: day > 0 };
}

module.exports = { headers, normalizeRecord, reconstruct };
