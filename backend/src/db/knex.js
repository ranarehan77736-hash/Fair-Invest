const knex = require("knex");
const env = require("../config/env");
const knexConfig = require("../../knexfile");

const nodeEnv = env.nodeEnv || "development";
const config = knexConfig[nodeEnv] || knexConfig.development;

const timezone = env.dbTimezone || env.mysqlTimezone || "+05:00";

function toPgTimezone(tz) {
  const clean = String(tz || "").trim();
  // PostgreSQL SET TIME ZONE uses POSIX sign inversion for numeric offsets, so map +05:00 -> Asia/Karachi
  if (clean === "+05:00" || clean === "+05") return "Asia/Karachi";
  return clean || "UTC";
}

let poolConfig = config.pool || {};

if (config.client === "mysql2") {
  poolConfig = {
    ...poolConfig,
    afterCreate(connection, done) {
      connection.query(`SET time_zone = '${timezone.replace(/'/g, "''")}'`, (error) => {
        if (error) {
          // eslint-disable-next-line no-console
          console.warn(`[DB] Failed to set MySQL time_zone=${timezone}:`, error.message);
          env.mysqlSessionTimezoneConfigured = false;
        } else {
          env.mysqlSessionTimezoneConfigured = true;
        }
        done(null, connection);
      });
    },
  };
} else if (config.client === "pg") {
  const pgTz = toPgTimezone(timezone);
  poolConfig = {
    ...poolConfig,
    afterCreate(connection, done) {
      connection.query(`SET TIME ZONE '${pgTz.replace(/'/g, "''")}'`, (error) => {
        if (error) {
          // eslint-disable-next-line no-console
          console.warn(`[DB] Failed to set PostgreSQL TIME ZONE=${pgTz}:`, error.message);
          env.mysqlSessionTimezoneConfigured = false;
        } else {
          env.mysqlSessionTimezoneConfigured = true;
        }
        done(null, connection);
      });
    },
  };
}

const db = knex({
  ...config,
  ...(config.client !== "sqlite3" ? { pool: poolConfig } : {}),
});

module.exports = db;
