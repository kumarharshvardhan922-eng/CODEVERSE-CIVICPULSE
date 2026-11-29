const crypto = require('crypto');
const { forbiddenError } = require('../utils/errors');

const CSRF_COOKIE_NAME = 'cp_csrf';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Double-submit CSRF protection for state-changing requests.
 * Requires matching cp_csrf cookie and X-CSRF-Token request header.
 */
function csrfProtect(req, _res, next) {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    return next();
  }

  const cookieToken = req.cookies && req.cookies[CSRF_COOKIE_NAME];
  const headerToken = req.header('X-CSRF-Token');

  if (!cookieToken || !headerToken) {
    return next(forbiddenError('Missing CSRF token', 'CSRF_TOKEN_MISSING'));
  }

  const cookieBuf = Buffer.from(String(cookieToken));
  const headerBuf = Buffer.from(String(headerToken));

  if (
    cookieBuf.length !== headerBuf.length ||
    !crypto.timingSafeEqual(cookieBuf, headerBuf)
  ) {
    return next(forbiddenError('Invalid CSRF token', 'CSRF_TOKEN_INVALID'));
  }

  return next();
}

module.exports = {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  csrfProtect,
};
