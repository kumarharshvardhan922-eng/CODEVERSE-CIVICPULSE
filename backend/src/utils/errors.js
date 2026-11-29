class AppError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function validationError(message, details) {
  return new AppError(400, 'VALIDATION_ERROR', message, details);
}

function notFoundError(message = 'Resource not found') {
  return new AppError(404, 'NOT_FOUND', message);
}

function badRequestError(code, message, details) {
  return new AppError(400, code, message, details);
}

function unauthorizedError(message = 'Authentication required', code = 'UNAUTHORIZED') {
  return new AppError(401, code, message);
}

function forbiddenError(message = 'Insufficient permissions', code = 'FORBIDDEN') {
  return new AppError(403, code, message);
}

module.exports = {
  AppError,
  validationError,
  notFoundError,
  badRequestError,
  unauthorizedError,
  forbiddenError,
};
