const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

const findEnvPaths = () => {
  const paths = [
    path.resolve(__dirname, "../../.env"), // backend/.env
    path.resolve(process.cwd(), "backend/.env"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "../../../.env"),
  ];
  return Array.from(new Set(paths.filter((p) => fs.existsSync(p))));
};

const envFiles = findEnvPaths();
if (envFiles.length > 0) {
  // Load in reverse order so backend/.env overrides root .env
  for (const envPath of envFiles.reverse()) {
    dotenv.config({ path: envPath, override: true });
    // eslint-disable-next-line no-console
    console.log(`[Env] Loaded environment from: ${envPath}`);
  }
}

function sanitizeEnvValue(value) {
  if (value == null) return value;
  const trimmed = String(value).trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function normalizeOrigin(raw) {
  const cleaned = sanitizeEnvValue(raw);
  if (!cleaned) return "";
  try {
    const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    return new URL(withScheme).origin;
  } catch {
    return cleaned.replace(/\/+$/, "");
  }
}

function parseOriginsList(rawValue) {
  if (!rawValue) return [];
  return String(rawValue)
    .split(",")
    .map((entry) => normalizeOrigin(entry))
    .filter(Boolean);
}

const nodeEnv = process.env.NODE_ENV || "development";
const isProduction = nodeEnv === "production";

const rawPort = process.env.PORT || 5000;
const port = !isNaN(rawPort) && !isNaN(parseFloat(rawPort)) ? Number(rawPort) : rawPort;

const railwayPublicOrigin = process.env.RAILWAY_PUBLIC_DOMAIN
  ? normalizeOrigin(`https://${process.env.RAILWAY_PUBLIC_DOMAIN}`)
  : "";

const frontendOrigins = parseOriginsList(process.env.FRONTEND_URL || process.env.CLIENT_URL);
const adminOrigins = parseOriginsList(process.env.ADMIN_URL);
const extraCorsOrigins = parseOriginsList(process.env.CORS_ORIGINS);

const devLocalOrigins = isProduction
  ? []
  : [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://localhost:5000",
      "http://localhost:3000",
      "http://127.0.0.1:5173",
      "http://127.0.0.1:5174",
    ];

const allowedOrigins = Array.from(
  new Set([
    ...frontendOrigins,
    ...adminOrigins,
    ...extraCorsOrigins,
    ...(railwayPublicOrigin ? [railwayPublicOrigin] : []),
    ...devLocalOrigins,
  ]),
);

function isOriginAllowed(origin) {
  if (!origin) return true;
  const cleanOrigin = normalizeOrigin(origin);
  if (allowedOrigins.includes(cleanOrigin)) return true;
  if (!isProduction && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(cleanOrigin)) {
    return true;
  }
  return false;
}

const uploadsDir = process.env.UPLOADS_DIR
  ? path.resolve(sanitizeEnvValue(process.env.UPLOADS_DIR))
  : path.resolve(__dirname, "../../uploads");

const env = {
  nodeEnv,
  isProduction,
  port,
  clientUrl: frontendOrigins[0] || railwayPublicOrigin || "http://localhost:5173",
  adminUrl: adminOrigins[0] || "",
  allowedOrigins,
  isOriginAllowed,
  serveStatic: process.env.SERVE_STATIC !== "false",
  frontendRoot: sanitizeEnvValue(process.env.FRONTEND_ROOT) || "",
  adminRoot: sanitizeEnvValue(process.env.ADMIN_ROOT) || "",
  uploadsDir,
  jwtAccessSecret: sanitizeEnvValue(process.env.JWT_ACCESS_SECRET) || "dev_access_secret",
  jwtRefreshSecret: sanitizeEnvValue(process.env.JWT_REFRESH_SECRET) || "dev_refresh_secret",
  jwtAccessExpiresIn: sanitizeEnvValue(process.env.JWT_ACCESS_EXPIRES_IN) || "15m",
  jwtRefreshExpiresIn: sanitizeEnvValue(process.env.JWT_REFRESH_EXPIRES_IN) || "7d",
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 5000),
  smtp: {
    host: sanitizeEnvValue(process.env.SMTP_HOST),
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE === "true",
    user: sanitizeEnvValue(process.env.SMTP_USER),
    pass: sanitizeEnvValue(process.env.SMTP_PASS),
    fromName: sanitizeEnvValue(process.env.SMTP_FROM_NAME) || "FairInvest",
    fromEmail: sanitizeEnvValue(process.env.SMTP_FROM_EMAIL),
  },
  skipSignupOtp: process.env.REQUIRE_SIGNUP_OTP !== "true",
  enableForgotPasswordOtp: process.env.ENABLE_FORGOT_PASSWORD_OTP !== "false",
  profitDayMode: sanitizeEnvValue(process.env.PROFIT_DAY_MODE) || "calendar",
  profitUtcOffsetHours: Number(process.env.PROFIT_UTC_OFFSET_HOURS || 5),
  dbTimezone:
    sanitizeEnvValue(process.env.DB_TIMEZONE || process.env.PG_TIMEZONE || process.env.MYSQL_TIMEZONE) ||
    "+05:00",
  mysqlTimezone: sanitizeEnvValue(process.env.MYSQL_TIMEZONE) || "+05:00",
  mysqlSessionTimezoneConfigured: false,
  enablePrincipalRefund: process.env.ENABLE_PRINCIPAL_REFUND === "true",
  autoProfitEnabled: process.env.AUTO_PROFIT_ENABLED !== "false",
  autoProfitIntervalMinutes: Math.max(5, Number(process.env.AUTO_PROFIT_INTERVAL_MINUTES || 5)),
};

function assertProductionEnv() {
  if (!env.isProduction) return;
  const errors = [];

  const isWeakSecret = (val) =>
    !val ||
    val.length < 24 ||
    val === "dev_access_secret" ||
    val === "dev_refresh_secret" ||
    val.startsWith("replace_with_");

  if (isWeakSecret(env.jwtAccessSecret)) {
    errors.push("JWT_ACCESS_SECRET must be set to a strong random secret (>= 24 chars) in production.");
  }
  if (isWeakSecret(env.jwtRefreshSecret)) {
    errors.push("JWT_REFRESH_SECRET must be set to a strong random secret (>= 24 chars) in production.");
  }
  if (env.jwtAccessSecret === env.jwtRefreshSecret) {
    errors.push("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct in production.");
  }

  const hasDatabase = Boolean(
    process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      process.env.PGHOST ||
      process.env.MYSQL_URL ||
      process.env.MYSQLHOST ||
      process.env.DB_HOST,
  );
  if (process.env.DB_CLIENT !== "sqlite3" && !hasDatabase) {
    errors.push(
      "Database variables (DATABASE_URL / POSTGRES_URL / PGHOST..PGDATABASE for PostgreSQL, or MYSQL_URL / DB_* for MySQL) are required in production.",
    );
  }

  if (errors.length > 0) {
    throw new Error(`Invalid production environment configuration:\n- ${errors.join("\n- ")}`);
  }
}

env.assertProductionEnv = assertProductionEnv;

module.exports = env;
