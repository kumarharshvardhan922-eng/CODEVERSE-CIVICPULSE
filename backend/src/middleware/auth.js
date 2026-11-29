const jwt = require('jsonwebtoken');
const { getEnv } = require('../config/environment');
const { User } = require('../models/User');
const { unauthorizedError, forbiddenError } = require('../utils/errors');

const ACCESS_COOKIE_NAME = 'cp_access';

function parseUserFromDoc(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    authorityLevel: user.authorityLevel || null,
    organization: user.organization || null,
    scope: {
      areaIds: Array.isArray(user.scope?.areaIds)
        ? user.scope.areaIds.map(String)
        : [],
      departments: Array.isArray(user.scope?.departments)
        ? user.scope.departments
        : [],
    },
    areaId: user.areaId ? String(user.areaId) : null,
    approvalStatus: user.approvalStatus,
    isEmailVerified: Boolean(user.isEmailVerified),
    followedAreas: Array.isArray(user.followedAreas)
      ? user.followedAreas.map(String)
      : [],
  };
}

/**
 * Authenticates requests using the HttpOnly access token cookie.
 * Rejects unauthenticated, expired, or suspended accounts.
 */
async function authenticate(req, _res, next) {
  try {
    const token = req.cookies && req.cookies[ACCESS_COOKIE_NAME];
    if (!token) {
      return next(unauthorizedError('Authentication required'));
    }

    const config = getEnv();
    let payload;
    try {
      payload = jwt.verify(token, config.ACCESS_TOKEN_SECRET);
    } catch (_err) {
      return next(unauthorizedError('Invalid or expired session token'));
    }

    const user = await User.findById(payload.sub).lean();
    if (!user) {
      return next(unauthorizedError('User account no longer exists'));
    }

    if (user.approvalStatus === 'suspended') {
      return next(forbiddenError('Account is suspended', 'ACCOUNT_SUSPENDED'));
    }

    req.user = parseUserFromDoc(user);
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Optional authentication: populates req.user if a valid cookie is present,
 * otherwise proceeds with req.user = null without throwing.
 */
async function optionalAuth(req, _res, next) {
  try {
    const token = req.cookies && req.cookies[ACCESS_COOKIE_NAME];
    if (!token) {
      req.user = null;
      return next();
    }

    const config = getEnv();
    try {
      const payload = jwt.verify(token, config.ACCESS_TOKEN_SECRET);
      const user = await User.findById(payload.sub).lean();
      if (user && user.approvalStatus !== 'suspended') {
        req.user = parseUserFromDoc(user);
      } else {
        req.user = null;
      }
    } catch (_err) {
      req.user = null;
    }

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  ACCESS_COOKIE_NAME,
  authenticate,
  optionalAuth,
  parseUserFromDoc,
};
