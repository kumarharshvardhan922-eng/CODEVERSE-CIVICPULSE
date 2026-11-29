const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getEnv } = require('../config/environment');
const Area = require('../models/Area');
const { User } = require('../models/User');
const { RoleRequest } = require('../models/RoleRequest');
const { recordAudit } = require('./auditService');
const {
  AppError,
  badRequestError,
  unauthorizedError,
  forbiddenError,
} = require('../utils/errors');

const BCRYPT_COST = 12;
const MAX_FAILED_LOGINS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const ACCESS_TOKEN_TTL = '1h';

function serializeSelfUser(userDoc) {
  const obj = userDoc.toObject ? userDoc.toObject() : userDoc;
  return {
    id: String(obj._id),
    name: obj.name,
    email: obj.email,
    phone: obj.phone || null,
    role: obj.role,
    authorityLevel: obj.authorityLevel || null,
    organization: obj.organization?.name ? obj.organization : null,
    scope: {
      areaIds: Array.isArray(obj.scope?.areaIds)
        ? obj.scope.areaIds.map(String)
        : [],
      departments: Array.isArray(obj.scope?.departments)
        ? obj.scope.departments
        : [],
    },
    areaId: obj.areaId ? String(obj.areaId) : null,
    isEmailVerified: Boolean(obj.isEmailVerified),
    approvalStatus: obj.approvalStatus,
    followedAreas: Array.isArray(obj.followedAreas)
      ? obj.followedAreas.map(String)
      : [],
    createdAt: obj.createdAt,
  };
}

function issueAccessToken(userId) {
  const config = getEnv();
  return jwt.sign({ sub: String(userId) }, config.ACCESS_TOKEN_SECRET, {
    expiresIn: ACCESS_TOKEN_TTL,
  });
}

async function signup(input, ip = null) {
  const existing = await User.findOne({ email: input.email }).lean();
  if (existing) {
    // Generic message to avoid revealing whether an email is already registered
    throw badRequestError(
      'SIGNUP_FAILED',
      'Unable to complete registration with the provided details'
    );
  }

  if (input.areaId) {
    const areaExists = await Area.exists({ _id: input.areaId });
    if (!areaExists) {
      throw badRequestError('INVALID_AREA', 'The specified areaId does not exist');
    }
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);

  // Security rule: self-signup ALWAYS creates role='user' regardless of any client fields.
  const user = await User.create({
    name: input.name,
    email: input.email,
    phone: input.phone || null,
    passwordHash,
    role: 'user',
    authorityLevel: null,
    scope: { areaIds: [], departments: [] },
    areaId: input.areaId || null,
    isEmailVerified: false,
    approvalStatus: 'approved',
  });

  await recordAudit({
    actorId: user._id,
    action: 'USER_SIGNUP',
    targetType: 'User',
    targetId: user._id,
    after: { role: 'user', areaId: user.areaId ? String(user.areaId) : null },
    ip,
  });

  const token = issueAccessToken(user._id);
  return {
    user: serializeSelfUser(user),
    accessToken: token,
  };
}

async function login({ email, password }, ip = null) {
  const user = await User.findOne({ email }).select('+passwordHash');

  if (!user) {
    throw unauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
    throw new AppError(
      423,
      'ACCOUNT_LOCKED',
      'Account temporarily locked due to repeated failed login attempts. Try again later.'
    );
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    const nextFailures = (user.failedLoginAttempts || 0) + 1;
    const update = { failedLoginAttempts: nextFailures };
    if (nextFailures >= MAX_FAILED_LOGINS) {
      update.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
    }
    await User.updateOne({ _id: user._id }, { $set: update });

    if (nextFailures >= MAX_FAILED_LOGINS) {
      throw new AppError(
        423,
        'ACCOUNT_LOCKED',
        'Account temporarily locked due to repeated failed login attempts. Try again later.'
      );
    }
    throw unauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.approvalStatus === 'suspended') {
    throw forbiddenError('Account is suspended', 'ACCOUNT_SUSPENDED');
  }

  if (user.failedLoginAttempts > 0 || user.lockUntil) {
    await User.updateOne(
      { _id: user._id },
      { $set: { failedLoginAttempts: 0, lockUntil: null } }
    );
  }

  const token = issueAccessToken(user._id);
  await recordAudit({
    actorId: user._id,
    action: 'USER_LOGIN',
    targetType: 'User',
    targetId: user._id,
    ip,
  });

  return {
    user: serializeSelfUser(user),
    accessToken: token,
  };
}

async function getCurrentUser(userId) {
  const user = await User.findById(userId).lean();
  if (!user) {
    throw unauthorizedError('User account not found');
  }
  return serializeSelfUser(user);
}

async function requestRole(userId, input, ip = null) {
  const existingPending = await RoleRequest.findOne({
    userId,
    status: 'pending',
  }).lean();
  if (existingPending) {
    throw badRequestError(
      'PENDING_REQUEST_EXISTS',
      'You already have a pending role request under review'
    );
  }

  const reqDoc = await RoleRequest.create({
    userId,
    requestedRole: input.requestedRole,
    authorityLevel:
      input.requestedRole === 'authority' ? input.authorityLevel : null,
    organization:
      input.requestedRole === 'stakeholder' ? input.organization : undefined,
    requestedScope: {
      areaIds: input.areaIds || [],
      departments: input.departments || [],
    },
    evidenceNote: input.evidenceNote,
    status: 'pending',
  });

  await recordAudit({
    actorId: userId,
    action: 'ROLE_REQUEST_SUBMITTED',
    targetType: 'RoleRequest',
    targetId: reqDoc._id,
    after: {
      requestedRole: reqDoc.requestedRole,
      authorityLevel: reqDoc.authorityLevel,
      status: reqDoc.status,
    },
    ip,
  });

  return {
    id: String(reqDoc._id),
    userId: String(reqDoc.userId),
    requestedRole: reqDoc.requestedRole,
    authorityLevel: reqDoc.authorityLevel,
    organization: reqDoc.organization?.name ? reqDoc.organization : null,
    requestedScope: {
      areaIds: (reqDoc.requestedScope?.areaIds || []).map(String),
      departments: reqDoc.requestedScope?.departments || [],
    },
    evidenceNote: reqDoc.evidenceNote,
    status: reqDoc.status,
    createdAt: reqDoc.createdAt,
  };
}

module.exports = {
  BCRYPT_COST,
  MAX_FAILED_LOGINS,
  signup,
  login,
  getCurrentUser,
  requestRole,
  serializeSelfUser,
};
