const { User } = require('../models/User');
const { RoleRequest } = require('../models/RoleRequest');
const { recordAudit } = require('./auditService');
const notificationService = require('./notificationService');
const { badRequestError, notFoundError } = require('../utils/errors');

function serializeRoleRequest(doc) {
  const userObj =
    doc.userId && typeof doc.userId === 'object' && doc.userId._id
      ? { id: String(doc.userId._id), name: doc.userId.name, role: doc.userId.role }
      : null;

  return {
    id: String(doc._id),
    userId: userObj ? userObj.id : String(doc.userId),
    ...(userObj ? { user: userObj } : {}),
    requestedRole: doc.requestedRole,
    authorityLevel: doc.authorityLevel || null,
    organization: doc.organization?.name ? doc.organization : null,
    requestedScope: {
      areaIds: (doc.requestedScope?.areaIds || []).map(String),
      departments: doc.requestedScope?.departments || [],
    },
    evidenceNote: doc.evidenceNote,
    status: doc.status,
    reviewedBy: doc.reviewedBy ? String(doc.reviewedBy) : null,
    reviewedAt: doc.reviewedAt || null,
    reviewNote: doc.reviewNote || null,
    createdAt: doc.createdAt,
  };
}

async function listRoleRequests({ status, page = 1, limit = 20 }) {
  const filter = {};
  if (status) {
    filter.status = status;
  }

  const total = await RoleRequest.countDocuments(filter);
  const docs = await RoleRequest.find(filter)
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate('userId', 'name role')
    .lean();

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    items: docs.map(serializeRoleRequest),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
    },
  };
}

async function approveRoleRequest(requestId, adminUserId, input = {}, ip = null) {
  const roleReq = await RoleRequest.findById(requestId);
  if (!roleReq) {
    throw notFoundError('Role request not found');
  }
  if (roleReq.status !== 'pending') {
    throw badRequestError(
      'ALREADY_REVIEWED',
      `Role request has already been ${roleReq.status}`
    );
  }

  const targetUser = await User.findById(roleReq.userId);
  if (!targetUser) {
    throw notFoundError('Target user not found');
  }

  const beforeState = {
    role: targetUser.role,
    authorityLevel: targetUser.authorityLevel,
    scope: {
      areaIds: (targetUser.scope?.areaIds || []).map(String),
      departments: targetUser.scope?.departments || [],
    },
    approvalStatus: targetUser.approvalStatus,
  };

  const resolvedLevel =
    roleReq.requestedRole === 'authority'
      ? input.authorityLevel || roleReq.authorityLevel
      : null;

  const resolvedScope = {
    areaIds:
      input.scope?.areaIds ?? roleReq.requestedScope?.areaIds ?? [],
    departments:
      input.scope?.departments ?? roleReq.requestedScope?.departments ?? [],
  };

  targetUser.role = roleReq.requestedRole;
  targetUser.authorityLevel = resolvedLevel;
  if (roleReq.requestedRole === 'stakeholder' && roleReq.organization?.name) {
    targetUser.organization = roleReq.organization;
  }
  targetUser.scope = resolvedScope;
  targetUser.approvalStatus = 'approved';
  await targetUser.save();

  roleReq.status = 'approved';
  roleReq.reviewedBy = adminUserId;
  roleReq.reviewedAt = new Date();
  roleReq.reviewNote = input.reviewNote || null;
  await roleReq.save();

  const afterState = {
    role: targetUser.role,
    authorityLevel: targetUser.authorityLevel,
    scope: {
      areaIds: (targetUser.scope?.areaIds || []).map(String),
      departments: targetUser.scope?.departments || [],
    },
    approvalStatus: targetUser.approvalStatus,
  };

  await recordAudit({
    actorId: adminUserId,
    action: 'ROLE_REQUEST_APPROVED',
    targetType: 'User',
    targetId: targetUser._id,
    before: beforeState,
    after: afterState,
    ip,
  });

  await notificationService.createNotification({
    userId: targetUser._id,
    type: 'ROLE_REQUEST_DECIDED',
    title: 'Role Request Approved',
    message: `Your request for ${targetUser.role}${targetUser.authorityLevel ? ` (${targetUser.authorityLevel})` : ''} has been approved.`,
  });

  return serializeRoleRequest(roleReq);
}

async function rejectRoleRequest(requestId, adminUserId, input = {}, ip = null) {
  const roleReq = await RoleRequest.findById(requestId);
  if (!roleReq) {
    throw notFoundError('Role request not found');
  }
  if (roleReq.status !== 'pending') {
    throw badRequestError(
      'ALREADY_REVIEWED',
      `Role request has already been ${roleReq.status}`
    );
  }

  const beforeState = { status: roleReq.status };

  roleReq.status = 'rejected';
  roleReq.reviewedBy = adminUserId;
  roleReq.reviewedAt = new Date();
  roleReq.reviewNote = input.reviewNote || null;
  await roleReq.save();

  await recordAudit({
    actorId: adminUserId,
    action: 'ROLE_REQUEST_REJECTED',
    targetType: 'RoleRequest',
    targetId: roleReq._id,
    before: beforeState,
    after: { status: 'rejected', reviewNote: roleReq.reviewNote },
    ip,
  });

  await notificationService.createNotification({
    userId: roleReq.userId,
    type: 'ROLE_REQUEST_DECIDED',
    title: 'Role Request Rejected',
    message: `Your role request was rejected${roleReq.reviewNote ? `: ${roleReq.reviewNote}` : '.'}`,
  });

  return serializeRoleRequest(roleReq);
}

async function listUsers({ page = 1, limit = 30 } = {}) {
  const total = await User.countDocuments();
  const docs = await User.find()
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .lean();
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    items: docs.map((u) => ({
      id: String(u._id),
      name: u.name,
      email: u.email,
      role: u.role,
      authorityLevel: u.authorityLevel || null,
      approvalStatus: u.approvalStatus,
      scope: {
        areaIds: (u.scope?.areaIds || []).map(String),
        departments: u.scope?.departments || [],
      },
      areaId: u.areaId ? String(u.areaId) : null,
      createdAt: u.createdAt,
    })),
    pagination: { page, limit, total, totalPages, hasNextPage: page < totalPages },
  };
}

async function updateUser(targetUserId, adminUserId, input, ip = null) {
  const user = await User.findById(targetUserId);
  if (!user) throw notFoundError('User not found');

  const beforeState = {
    approvalStatus: user.approvalStatus,
    scope: {
      areaIds: (user.scope?.areaIds || []).map(String),
      departments: user.scope?.departments || [],
    },
  };

  if (input.approvalStatus) {
    user.approvalStatus = input.approvalStatus;
  }
  if (input.scope) {
    user.scope = {
      areaIds: input.scope.areaIds ?? user.scope?.areaIds ?? [],
      departments: input.scope.departments ?? user.scope?.departments ?? [],
    };
  }
  await user.save();

  const afterState = {
    approvalStatus: user.approvalStatus,
    scope: {
      areaIds: (user.scope?.areaIds || []).map(String),
      departments: user.scope?.departments || [],
    },
  };

  await recordAudit({
    actorId: adminUserId,
    action: 'ADMIN_USER_UPDATED',
    targetType: 'User',
    targetId: user._id,
    before: beforeState,
    after: afterState,
    ip,
  });

  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    authorityLevel: user.authorityLevel || null,
    approvalStatus: user.approvalStatus,
    scope: afterState.scope,
  };
}

module.exports = {
  listRoleRequests,
  approveRoleRequest,
  rejectRoleRequest,
  listUsers,
  updateUser,
};
