const { createHash } = require("node:crypto");
const { readFile, readdir } = require("node:fs/promises");
const path = require("node:path");
const { Client } = require("pg");
const portfolioDatabase = "railwayx_portfolio_dev";
require("dotenv").config({ quiet: true });

function isolatedConfig(mode) {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, TEST_DB_NAME } = process.env;
  const database = mode === "portfolio" ? portfolioDatabase
    : mode === "test" ? TEST_DB_NAME || "railwayx_test" : DB_NAME;
  const suffix = mode === "test" ? "_test" : "_dev";

  if (!["localhost", "127.0.0.1", "::1"].includes(DB_HOST) ||
      !DB_USER || !/^[a-z][a-z0-9_]{0,56}$/.test(database || "") ||
      !database.endsWith(suffix) || (mode === "test" && database === DB_NAME)) {
    throw new Error("Use explicit local database settings and a distinct _dev or _test database");
  }

  return { host: DB_HOST, port: DB_PORT || 5432, user: DB_USER,
    password: DB_PASSWORD, database };
}

async function migrate(client, database) {
  const identity = await client.query("SELECT current_database() AS name");
  if (identity.rows[0].name !== database) throw new Error("Unexpected database identity");

  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(180021)");
    await client.query(`CREATE TABLE IF NOT EXISTS public.railwayx_schema_migrations (
      version text PRIMARY KEY, checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const directory = path.join(__dirname, "migrations");
    for (const version of (await readdir(directory)).filter(name => /^\d+_.*\.sql$/.test(name)).sort()) {
      const sql = (await readFile(path.join(directory, version), "utf8")).replace(/\r\n/g, "\n");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const result = await client.query(
        "SELECT checksum FROM public.railwayx_schema_migrations WHERE version = $1", [version]
      );
      if (result.rowCount) {
        if (result.rows[0].checksum !== checksum) throw new Error(`Migration changed: ${version}`);
        continue;
      }
      await client.query(sql);
      await client.query(
        "INSERT INTO public.railwayx_schema_migrations (version, checksum) VALUES ($1, $2)",
        [version, checksum]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

function composeConfig(mode) {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DB_SSL, NODE_ENV } = process.env;
  if (DB_HOST !== "postgres" || DB_PORT !== "5432" || DB_USER !== "railwayx" ||
      DB_NAME !== "railwayx_container" || !DB_PASSWORD || DB_SSL !== "false") {
    throw new Error("Expected the dedicated RailwayX Compose database settings");
  }
  if (mode === "compose-seed" && NODE_ENV !== "development") {
    throw new Error("Synthetic Compose seeding requires NODE_ENV=development");
  }
  return { host: DB_HOST, port: 5432, user: DB_USER, password: DB_PASSWORD, database: DB_NAME };
}

async function prepareDatabase(config, mode) {
  const client = new Client(config);
  try {
    await client.connect();
    await migrate(client, config.database);
    if (mode === "portfolio") console.log(await require("./seed-portfolio").seedPortfolio(client));
    if (mode === "dev" || mode === "compose-seed") console.log(await require("./seed").seed(client));
    console.log(`Ready: ${config.database}`);
  } finally {
    await client.end();
  }
}

async function setup(mode) {
  if (mode === "compose-migrate" || mode === "compose-seed") {
    return prepareDatabase(composeConfig(mode), mode);
  }

  const config = isolatedConfig(mode);
  if (mode === "dev" && config.database === portfolioDatabase) {
    throw new Error("Use npm run portfolio:setup for the portfolio database");
  }
  const maintenance = new Client({ ...config, database: "postgres" });
  try {
    await maintenance.connect();
    const existing = await maintenance.query("SELECT 1 FROM pg_database WHERE datname = $1", [config.database]);
    if (!existing.rowCount) {
      try {
        // The database name is restricted to lowercase identifier characters above.
        await maintenance.query(`CREATE DATABASE "${config.database}"`);
      } catch (error) {
        if (error.code !== "42P04" && error.code !== "23505") throw error;
      }
    }
  } finally {
    await maintenance.end();
  }

  await prepareDatabase(config, mode);
}

if (require.main === module) {
  const mode = process.argv[2];
  if (!["dev", "test", "portfolio", "compose-migrate", "compose-seed"].includes(mode)) {
    throw new Error("Expected dev, test, portfolio, compose-migrate or compose-seed");
  }
  setup(mode).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { isolatedConfig };
