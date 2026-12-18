require("dotenv").config();
const path = require("path");

function parseConnectionUrl(rawUrl, defaultPort) {
  try {
    const parsed = new URL(rawUrl);
    return {
      host: parsed.hostname,
      port: Number(parsed.port || defaultPort),
      user: decodeURIComponent(parsed.username || ""),
      password: decodeURIComponent(parsed.password || ""),
      database: parsed.pathname ? parsed.pathname.replace(/^\//, "") : "",
    };
  } catch (error) {
    throw new Error(`Invalid database connection URL: ${error.message}`);
  }
}

function isPostgresUrl(rawUrl) {
  return /^postgres(ql)?:\/\//i.test(String(rawUrl || "").trim());
}

function isMysqlUrl(rawUrl) {
  return /^mysql2?:\/\//i.test(String(rawUrl || "").trim());
}

function resolveDbClient() {
  const explicit = String(process.env.DB_CLIENT || "").trim().toLowerCase();
  if (explicit === "postgres" || explicit === "postgresql" || explicit === "pg") return "pg";
  if (explicit === "mysql" || explicit === "mysql2") return "mysql2";
  if (explicit === "sqlite" || explicit === "sqlite3") return "sqlite3";

  if (
    process.env.POSTGRES_URL ||
    isPostgresUrl(process.env.DATABASE_URL) ||
    process.env.PGHOST
  ) {
    return "pg";
  }
  if (
    process.env.MYSQL_URL ||
    isMysqlUrl(process.env.DATABASE_URL) ||
    process.env.MYSQLHOST ||
    process.env.DB_HOST
  ) {
    return "mysql2";
  }
  return process.env.NODE_ENV === "production" ? "pg" : "sqlite3";
}

function resolvePostgresConnection() {
  const connectionUrl =
    process.env.POSTGRES_URL ||
    (isPostgresUrl(process.env.DATABASE_URL) ? process.env.DATABASE_URL : "");

  const base = connectionUrl
    ? parseConnectionUrl(connectionUrl, 5432)
    : {
        host: process.env.PGHOST || process.env.DB_HOST,
        port: Number(process.env.PGPORT || process.env.DB_PORT || 5432),
        user: process.env.PGUSER || process.env.DB_USER,
        password: process.env.PGPASSWORD ?? process.env.DB_PASSWORD,
        database: process.env.PGDATABASE || process.env.DB_NAME,
      };

  const sslExplicitOff =
    process.env.PGSSLMODE === "disable" ||
    process.env.DB_SSL === "false" ||
    process.env.PG_SSL === "false";
  const sslExplicitOn =
    process.env.PG_SSL === "true" ||
    process.env.DB_SSL === "true" ||
    /sslmode=require/i.test(connectionUrl);
  const isRailwayExternalHost = Boolean(
    base.host &&
      /\.proxy\.rlwy\.net$|\.railway\.app$/i.test(base.host) &&
      !base.host.endsWith(".railway.internal"),
  );

  if (!sslExplicitOff && (sslExplicitOn || isRailwayExternalHost)) {
    base.ssl = {
      rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === "true",
    };
  }

  return base;
}

function resolveMysqlConnection() {
  const connectionUrl =
    process.env.MYSQL_URL ||
    (isMysqlUrl(process.env.DATABASE_URL) ? process.env.DATABASE_URL : "");
  const base = connectionUrl
    ? parseConnectionUrl(connectionUrl, 3306)
    : {
        host: process.env.MYSQLHOST || process.env.DB_HOST,
        port: Number(process.env.MYSQLPORT || process.env.DB_PORT || 3306),
        user: process.env.MYSQLUSER || process.env.DB_USER,
        password: process.env.MYSQLPASSWORD ?? process.env.DB_PASSWORD,
        database: process.env.MYSQLDATABASE || process.env.DB_NAME,
      };

  const sslEnabled =
    process.env.MYSQL_SSL === "true" ||
    process.env.DB_SSL === "true" ||
    (connectionUrl && /ssl-mode=required|ssl=true/i.test(connectionUrl));

  if (sslEnabled) {
    base.ssl = {
      rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false",
    };
  }

  return base;
}

const dbClient = resolveDbClient();
const poolMax = Math.max(2, Number(process.env.DB_POOL_MAX || 10));

const shared = {
  client: dbClient,
  useNullAsDefault: true,
  migrations: {
    directory: path.join(__dirname, "src/db/migrations"),
  },
  seeds: {
    directory: path.join(__dirname, "src/db/seeds"),
  },
  pool:
    dbClient === "sqlite3"
      ? {}
      : {
          min: 0,
          max: poolMax,
          acquireTimeoutMillis: 30000,
        },
};

const sqliteConnection = {
  filename: process.env.DB_FILENAME || path.join(__dirname, "dev.sqlite3"),
};

const resolvedConnection =
  dbClient === "pg"
    ? resolvePostgresConnection()
    : dbClient === "mysql2"
      ? resolveMysqlConnection()
      : sqliteConnection;

if (process.env.NODE_ENV === "production" && dbClient !== "sqlite3") {
  const missing = [];
  if (!resolvedConnection?.host) {
    missing.push(
      dbClient === "pg"
        ? "DATABASE_URL / POSTGRES_URL / PGHOST"
        : "MYSQL_URL / MYSQLHOST / DB_HOST",
    );
  }
  if (!resolvedConnection?.user) {
    missing.push(dbClient === "pg" ? "PGUSER / DB_USER" : "MYSQLUSER / DB_USER");
  }
  if (!resolvedConnection?.database) {
    missing.push(dbClient === "pg" ? "PGDATABASE / DB_NAME" : "MYSQLDATABASE / DB_NAME");
  }
  if (missing.length > 0) {
    // eslint-disable-next-line no-console
    console.error(`[DB] Missing required production ${dbClient} configuration: ${missing.join(", ")}`);
  }
}

module.exports = {
  development: {
    ...shared,
    connection: resolvedConnection,
  },
  production: {
    ...shared,
    connection: resolvedConnection,
  },
  test: {
    ...shared,
    connection: resolvedConnection,
  },
};
