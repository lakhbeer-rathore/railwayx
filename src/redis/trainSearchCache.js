const config = require("../config/redis");
const { redisCommand } = require("./client");
const metrics = require("../observability/metrics");

const maxBytes = 512 * 1024;
const integerFields = ["id", "train_number", "from_sequence", "to_sequence", "journey_id"];
const nullableIntegers = ["speed", "departure_day", "arrival_day"];
const nullableTimes = ["departure_time", "arrival_time"];
const textFields = ["name", "type", "from", "to", "journey_date", "status"];
const fieldCount = integerFields.length + nullableIntegers.length + nullableTimes.length + textFields.length;

function validRow(row, from, to, date) {
  return row !== null && typeof row === "object" && Object.keys(row).length === fieldCount &&
    integerFields.every(key => Number.isInteger(row[key])) &&
    nullableIntegers.every(key => row[key] === null || Number.isInteger(row[key])) &&
    nullableTimes.every(key => row[key] === null || typeof row[key] === "string") &&
    textFields.every(key => typeof row[key] === "string") &&
    row.from === from && row.to === to && row.journey_date === date && row.status === "SCHEDULED" &&
    row.from_sequence < row.to_sequence;
}

async function cachedTrainSearch(from, to, date, queryPostgres) {
  const key = `${config.namespace}:search:v${config.searchVersion}:${from}:${to}:${date}`;
  const cached = await redisCommand(redis => redis.get(key));
  if (typeof cached === "string" && Buffer.byteLength(cached) <= maxBytes) {
    try {
      const rows = JSON.parse(cached);
      if (Array.isArray(rows) && rows.every(row => validRow(row, from, to, date))) {
        metrics.searchCacheHits++;
        return rows;
      }
    } catch {
      // A PostgreSQL result replaces malformed or incompatible cache entries.
    }
  }

  if (cached === undefined) metrics.searchCacheBypasses++;
  else metrics.searchCacheMisses++;
  const rows = await queryPostgres();
  if (config.url) {
    const payload = JSON.stringify(rows);
    if (Buffer.byteLength(payload) <= maxBytes) {
      await redisCommand(redis => redis.set(key, payload, { expiration: { type: "EX", value: config.searchTtlSeconds } }));
    }
  }
  return rows;
}

module.exports = { cachedTrainSearch };
