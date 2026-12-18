const multer = require("multer");
const ApiError = require("../utils/ApiError");

function notFoundHandler(req, _res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

function errorHandler(error, req, res, _next) {
  let statusCode = error.statusCode || 500;
  let message = error.message || "Internal server error";

  if (error instanceof multer.MulterError) {
    statusCode = 400;
    if (error.code === "LIMIT_FILE_SIZE") {
      message = "Uploaded file is too large.";
    } else {
      message = error.message || "File upload failed.";
    }
  }

  if (statusCode >= 500) {
    // eslint-disable-next-line no-console
    console.error(`[API Error] ${req.method} ${req.originalUrl} -> ${statusCode}: ${message}`);
    if (process.env.NODE_ENV === "production") {
      message = "Internal server error";
    }
  }

  const response = {
    success: false,
    message,
  };

  if (error.details) {
    response.details = error.details;
  }

  if (process.env.NODE_ENV !== "production" && error.stack) {
    response.stack = error.stack;
  }

  res.status(statusCode).json(response);
}

module.exports = { notFoundHandler, errorHandler };
