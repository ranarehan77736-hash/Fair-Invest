const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const env = require("../config/env");
const ApiError = require("./ApiError");

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const MIME_TO_EXT = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);

function ensureUploadDirs() {
  const dirs = [
    env.uploadsDir,
    path.join(env.uploadsDir, "deposit-proofs"),
    path.join(env.uploadsDir, "payments"),
    path.join(env.uploadsDir, "plans"),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function getUploadSubdir(subdir) {
  ensureUploadDirs();
  const resolved = path.resolve(env.uploadsDir, subdir);
  if (!resolved.startsWith(path.resolve(env.uploadsDir) + path.sep)) {
    throw new ApiError(400, "Invalid upload directory");
  }
  return resolved;
}

function resolveUploadPath(relativeUploadPath) {
  if (!relativeUploadPath || typeof relativeUploadPath !== "string") return null;
  const cleaned = relativeUploadPath.replace(/^\/?uploads\/?/i, "");
  const root = path.resolve(env.uploadsDir);
  const fullPath = path.resolve(root, cleaned);
  if (!fullPath.startsWith(root + path.sep)) {
    return null;
  }
  return fullPath;
}

function createImageUploader({ subdirResolver, maxFileSizeBytes = 5 * 1024 * 1024 }) {
  ensureUploadDirs();
  return multer({
    storage: multer.diskStorage({
      destination(req, _file, callback) {
        try {
          const subdir =
            typeof subdirResolver === "function" ? subdirResolver(req) : subdirResolver;
          callback(null, getUploadSubdir(subdir));
        } catch (error) {
          callback(error);
        }
      },
      filename(_req, file, callback) {
        const rawExt = path.extname(file.originalname || "").toLowerCase();
        const safeExt = ALLOWED_EXTENSIONS.has(rawExt)
          ? rawExt
          : MIME_TO_EXT[file.mimetype] || ".png";
        const unique = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}`;
        callback(null, `${unique}${safeExt}`);
      },
    }),
    limits: { fileSize: maxFileSizeBytes },
    fileFilter(_req, file, callback) {
      if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
        return callback(
          new ApiError(400, "Only JPEG, PNG, WebP, and GIF image files are allowed."),
        );
      }
      return callback(null, true);
    },
  });
}

module.exports = {
  ensureUploadDirs,
  getUploadSubdir,
  resolveUploadPath,
  createImageUploader,
};
