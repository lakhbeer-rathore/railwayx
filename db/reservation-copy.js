const { spawnSync } = require("node:child_process");
const { mkdtemp, rmdir, unlink } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Client } = require("pg");
const { isolatedConfig } = require("./setup");

const archiveSource = "railwayx_realdata_dev";

async function copyReservationDatabase() {
  const config = isolatedConfig("reservation");
  const maintenance = new Client({ ...config, database: "postgres" });
  await maintenance.connect();
  try {
    await maintenance.query("SELECT pg_advisory_lock(180025)");
    const { rows } = await maintenance.query("SELECT datname FROM pg_database");
    const names = new Set(rows.map(row => row.datname));
    if (!names.has(config.database) && !names.has(archiveSource)) {
      throw new Error("Run the historical reference import before reservation setup");
    }
    if (!names.has(config.database)) await maintenance.query('CREATE DATABASE "railwayx_reservation_dev"');

    const target = new Client(config);
    await target.connect();
    try {
      const { rows: [shape] } = await target.query(`
        SELECT current_database() AS name, to_regclass('railwayx_reservation_copy') AS copied,
          to_regclass('railwayx_reference_import') AS reference,
          EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public') AS occupied
      `);
      if (shape.name !== "railwayx_reservation_dev") throw new Error("Wrong reservation database");
      if (shape.copied) {
        console.log("Persistent reservation snapshot already initialized");
        return;
      }
      if (!shape.reference) {
        if (shape.occupied) throw new Error("Reservation database contains an unrelated schema");
        if (!names.has(archiveSource)) throw new Error("Run the historical reference import before reservation setup");
        const dir = await mkdtemp(path.join(os.tmpdir(), "railwayx-local-snapshot-"));
        const file = path.join(dir, "historical.dump");
        const env = { ...process.env, PGHOST: config.host, PGPORT: String(config.port),
          PGUSER: config.user, PGPASSWORD: config.password || "" };
        function command(binary, args) {
          const result = spawnSync(binary, args, { env, windowsHide: true, stdio: "ignore" });
          if (result.status !== 0) throw new Error(binary + " failed. Check PostgreSQL client tools and database privileges.");
        }
        try {
          command("pg_dump", ["--no-password", "-Fc", "--dbname", archiveSource, "--file", file]);
          command("pg_restore", ["--no-password", "--single-transaction", "--no-owner", "--no-privileges",
            "--dbname", config.database, file]);
        } finally {
          await unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
          await rmdir(dir);
        }
      }

      await target.query("BEGIN");
      try {
        const report = [];
        for (const database of ["railwayx_portfolio_dev", "railwayx"]) {
          if (!names.has(database)) continue;
          const source = new Client({ ...config, database });
          await source.connect();
          try {
            await source.query("BEGIN READ ONLY");
            const counts = (await source.query("SELECT count(*)::integer AS bookings FROM bookings")).rows[0];
            const users = (await source.query(`
              SELECT u.name, lower(btrim(u.email)) AS email, u.password_hash, u.phone, u.created_at,
                     to_jsonb(u)->>'role' AS role, coalesce((to_jsonb(u)->>'login_enabled')::boolean, false) AS enabled
              FROM users u ORDER BY u.id
            `)).rows;
            let imported = 0, conflicts = 0;
            for (const user of users) {
              const existing = (await target.query(
                "SELECT password_hash FROM users WHERE lower(btrim(email))=$1", [user.email])).rows[0];
              if (existing) {
                if (existing.password_hash !== user.password_hash) conflicts++;
                continue;
              }
              await target.query(`
                INSERT INTO users(name,email,password_hash,phone,created_at,role,login_enabled)
                VALUES($1,$2,$3,CASE WHEN EXISTS(SELECT 1 FROM users WHERE phone=$4) THEN NULL ELSE $4 END,$5,$6,$7)
              `, [user.name,user.email,user.password_hash,user.phone,user.created_at,user.role || "USER",user.enabled]);
              imported++;
            }
            report.push({ database, imported, conflictingAccountsRetainedInSource: conflicts, bookingsRetainedInSource: counts.bookings });
            await source.query("COMMIT");
          } finally {
            await source.end();
          }
        }
        await target.query(`CREATE TABLE railwayx_reservation_copy (copied_at timestamptz NOT NULL DEFAULT now())`);
        await target.query("INSERT INTO railwayx_reservation_copy DEFAULT VALUES");
        await target.query("COMMIT");
        console.log({ cloned: archiveSource, target: config.database, report });
      } catch (error) {
        await target.query("ROLLBACK");
        throw error;
      }
    } finally {
      await target.end();
    }
  } finally {
    await maintenance.end();
  }
}

copyReservationDatabase().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
