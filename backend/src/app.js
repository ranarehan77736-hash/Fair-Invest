const express = require("express");
const fs = require("fs");
const path = require("path");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");

const env = require("./config/env");
const db = require("./db/knex");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");
const apiRouter = require("./routes");
const { writeAuditLog } = require("./utils/audit");
const { ensureUploadDirs } = require("./utils/uploads");

const app = express();
app.set("trust proxy", 1);

ensureUploadDirs();

const corsOptions = {
  origin(origin, callback) {
    if (!origin || env.isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Origin",
    "X-Requested-With",
    "Content-Type",
    "Accept",
    "Authorization",
    "X-Access-Token",
    "X-HTTP-Authorization",
  ],
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));
app.use(
  helmet({
    // SPA bundles load inline styles/fonts/charts; keep CORP cross-origin for /uploads.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(express.json({ limit: "2mb" }));
app.use(morgan(env.isProduction ? "combined" : "dev"));
app.use(
  rateLimit({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) =>
      req.method === "OPTIONS" ||
      req.path === "/health" ||
      req.path === "/api/health" ||
      req.path.startsWith("/admin") ||
      req.path.startsWith("/api/admin"),
  }),
);

app.use(writeAuditLog);
app.use("/uploads", (_req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
});
app.use("/uploads", express.static(env.uploadsDir));

app.get("/health", async (_req, res) => {
  try {
    await db.raw("SELECT 1");
    res.json({
      status: "online",
      service: "FairInvest Production API",
      db: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(503).json({
      status: "degraded",
      service: "FairInvest Production API",
      db: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
});

app.use("/api", apiRouter);

function isBuiltSpaIndex(indexPath) {
  if (!indexPath || !fs.existsSync(indexPath)) return false;
  try {
    const html = fs.readFileSync(indexPath, "utf8");
    // Guard against accidentally serving an unbuilt Vite dev index.html.
    if (html.includes("/src/main.jsx") || html.includes("/src/main.tsx")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resolveStaticDirs() {
  if (!env.serveStatic) {
    return { frontendDir: null, frontendIndex: null, adminDir: null, adminIndex: null };
  }

  const repoRoot = path.resolve(__dirname, "../..");
  const frontendCandidates = [
    env.frontendRoot ? path.resolve(env.frontendRoot) : null,
    path.join(repoRoot, "dist"),
  ].filter(Boolean);

  let frontendDir = null;
  let frontendIndex = null;
  for (const dir of frontendCandidates) {
    const candidateIndex = path.join(dir, "index.html");
    if (isBuiltSpaIndex(candidateIndex)) {
      frontendDir = dir;
      frontendIndex = candidateIndex;
      break;
    }
  }

  const adminCandidates = [
    env.adminRoot ? path.resolve(env.adminRoot) : null,
    frontendDir ? path.join(frontendDir, "admin") : null,
    path.join(repoRoot, "Adminpanel", "dist"),
  ].filter(Boolean);

  let adminDir = null;
  let adminIndex = null;
  for (const dir of adminCandidates) {
    const candidateIndex = path.join(dir, "index.html");
    if (isBuiltSpaIndex(candidateIndex)) {
      adminDir = dir;
      adminIndex = candidateIndex;
      break;
    }
  }

  return { frontendDir, frontendIndex, adminDir, adminIndex };
}

const { frontendDir, frontendIndex, adminDir, adminIndex } = resolveStaticDirs();

if (adminDir && adminIndex) {
  app.use((req, res, next) => {
    if (req.method === "GET" && req.originalUrl === "/admin") {
      return res.redirect(301, "/admin/");
    }
    return next();
  });
  app.use("/admin", express.static(adminDir));
  app.get(/^\/admin(?:\/.*)?$/, (_req, res) => {
    res.sendFile(adminIndex);
  });
}

if (frontendDir && frontendIndex) {
  app.use(express.static(frontendDir));
  app.get(/^\/(?!api(?:\/|$)|admin(?:\/|$)|uploads(?:\/|$)|socket\.io(?:\/|$)).*$/, (_req, res) => {
    res.sendFile(frontendIndex);
  });
} else {
  app.get("/", (_req, res) => {
    res.json({
      status: "online",
      service: "FairInvest Production API",
      health: "/api/health",
      version: "1.0.0",
    });
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
