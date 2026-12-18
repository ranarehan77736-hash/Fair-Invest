const http = require("http");
const app = require("./app");
const env = require("./config/env");
const { initializeSocket } = require("./socket");
const db = require("./db/knex");
const {
  creditPendingDailyProfitsForAllUsers,
  settleMaturedPrincipalsForAllUsers,
} = require("./services/investmentProfitService");
const { isSmtpConfigured } = require("./services/emailService");

env.assertProductionEnv();

const server = http.createServer(app);
const io = initializeSocket(server);

const AUTO_PROFIT_LOCK_NAME = "fairinvest_auto_profit_cycle";
const AUTO_PROFIT_PG_LOCK_KEY = 84291042;
let autoProfitTimer = null;
let isAutoProfitRunning = false;
let isShuttingDown = false;

function isPgClient() {
  const clientName = String(db?.client?.config?.client || "").toLowerCase();
  return clientName === "pg" || clientName === "postgres" || clientName === "postgresql";
}

function isMysqlClient() {
  const clientName = String(db?.client?.config?.client || "").toLowerCase();
  return clientName.includes("mysql");
}

async function acquireDistributedLock() {
  if (isPgClient()) {
    try {
      const result = await db.raw("SELECT pg_try_advisory_lock(?) AS acquired", [AUTO_PROFIT_PG_LOCK_KEY]);
      const rows = Array.isArray(result?.rows) ? result.rows : [];
      return Boolean(rows[0]?.acquired);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn("[Scheduler] Could not acquire PostgreSQL advisory lock:", error.message);
      return false;
    }
  }
  if (!isMysqlClient()) return true;
  try {
    const result = await db.raw("SELECT GET_LOCK(?, 0) AS acquired", [AUTO_PROFIT_LOCK_NAME]);
    const rows = Array.isArray(result?.[0]) ? result[0] : result;
    const acquired = Number(rows?.[0]?.acquired ?? rows?.[0]?.ACQUIRED ?? 0);
    return acquired === 1;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("[Scheduler] Could not acquire MySQL advisory lock:", error.message);
    return false;
  }
}

async function releaseDistributedLock() {
  if (isPgClient()) {
    try {
      await db.raw("SELECT pg_advisory_unlock(?)", [AUTO_PROFIT_PG_LOCK_KEY]);
    } catch {
      // ignore release errors
    }
    return;
  }
  if (!isMysqlClient()) return;
  try {
    await db.raw("SELECT RELEASE_LOCK(?)", [AUTO_PROFIT_LOCK_NAME]);
  } catch {
    // ignore release errors
  }
}

async function runAutoProfitCycle() {
  if (isAutoProfitRunning || isShuttingDown) return;
  isAutoProfitRunning = true;
  let lockAcquired = false;

  try {
    lockAcquired = await acquireDistributedLock();
    if (!lockAcquired) {
      // eslint-disable-next-line no-console
      console.log("[Scheduler] Skipping auto profit cycle (another instance holds the lock).");
      return;
    }

    const profitResult = await creditPendingDailyProfitsForAllUsers(db);
    const settleResult = await settleMaturedPrincipalsForAllUsers(db);
    // eslint-disable-next-line no-console
    console.log(
      `Auto profit cycle (${profitResult.profitDayMode || "calendar"}): users=${profitResult.usersProcessed}, credited=$${Number(profitResult.credited || 0).toFixed(2)}, entries=${profitResult.entries || 0}, still_behind=${profitResult.usersStillBehind || 0} user(s) / ${profitResult.investmentsStillBehind || 0} investment(s), matured=${settleResult.settledCount || 0}`,
    );
    if (Number(profitResult.usersStillBehind || 0) > 0) {
      // eslint-disable-next-line no-console
      console.warn(
        `Auto profit cycle: ${profitResult.usersStillBehind} user(s) still missing profit — will retry next cycle.`,
      );
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("Auto profit cycle failed:", error.message);
  } finally {
    if (lockAcquired) {
      await releaseDistributedLock();
    }
    isAutoProfitRunning = false;
  }
}

async function startServer() {
  try {
    await db.raw("SELECT 1");
    // eslint-disable-next-line no-console
    console.log("[DB] Connected successfully.");
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("[DB] Database connection failed at startup:", error.message);
    process.exit(1);
  }

  server.listen(env.port, () => {
    // eslint-disable-next-line no-console
    console.log(`FairInvest backend running on port ${env.port} (${env.nodeEnv})`);
    // eslint-disable-next-line no-console
    console.log(
      `Auth OTP: signup=${env.skipSignupOtp ? "off" : "on"}, forgot-password=${env.enableForgotPasswordOtp ? "on" : "off"}, smtp=${isSmtpConfigured() ? "configured" : "not configured"}`,
    );

    const intervalMinutes = env.autoProfitIntervalMinutes;
    if (env.autoProfitEnabled && env.nodeEnv !== "test") {
      runAutoProfitCycle();
      autoProfitTimer = setInterval(runAutoProfitCycle, intervalMinutes * 60 * 1000);
      // eslint-disable-next-line no-console
      console.log(
        `Auto profit scheduler enabled (every ${intervalMinutes} min, mode=${env.profitDayMode}, utc+${env.profitUtcOffsetHours}, tz=${env.mysqlTimezone}, principal_refund=${env.enablePrincipalRefund ? "on" : "off"})`,
      );
    } else {
      // eslint-disable-next-line no-console
      console.log("Auto profit scheduler is disabled.");
    }
  });
}

function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  // eslint-disable-next-line no-console
  console.log(`[Server] Received ${signal}. Shutting down gracefully...`);

  if (autoProfitTimer) {
    clearInterval(autoProfitTimer);
    autoProfitTimer = null;
  }

  const forceExitTimer = setTimeout(() => {
    // eslint-disable-next-line no-console
    console.error("[Server] Forced exit after shutdown timeout.");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  io.close(() => {
    server.close(async () => {
      try {
        await db.destroy();
      } catch {
        // ignore
      }
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
  });
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

server.on("close", () => {
  if (autoProfitTimer) {
    clearInterval(autoProfitTimer);
    autoProfitTimer = null;
  }
});

if (require.main === module) {
  startServer();
}

module.exports = { server, app, io, startServer };
