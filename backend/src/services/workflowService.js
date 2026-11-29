const { Report, REPORT_STATUSES } = require('../models/Report');
const { StatusHistory } = require('../models/StatusHistory');
const { ResolutionVote } = require('../models/ResolutionVote');
const { Evidence } = require('../models/Evidence');
const { User } = require('../models/User');
const workflowConfig = require('../config/workflowConfig');
const { hasScope } = require('../middleware/authorize');
const { recordAudit } = require('./auditService');
const notificationService = require('./notificationService');
const {
  badRequestError,
  forbiddenError,
  notFoundError,
} = require('../utils/errors');

/**
 * Single source of truth for report status transitions.
 * Actor tokens:
 *  - 'system': automated internal transition only (credibility SUPPORTED, confirmation rule met)
 *  - 'authority_in_scope': ward_officer / department_head / commissioner with matching scope
 *  - 'moderator': authority with authorityLevel === 'moderator'
 *  - 'eligible_citizen': signed-in role='user' in area (or original reporter), never stakeholder or proposer
 */
const TRANSITION_TABLE = Object.freeze({
  REPORTED: Object.freeze({
    VALIDATED: ['system'],
    ACKNOWLEDGED: ['authority_in_scope'],
    UNDER_REVIEW: ['moderator'],
  }),
  VALIDATED: Object.freeze({
    ACKNOWLEDGED: ['authority_in_scope'],
    UNDER_REVIEW: ['moderator'],
  }),
  ACKNOWLEDGED: Object.freeze({
    IN_PROGRESS: ['authority_in_scope'],
    UNDER_REVIEW: ['moderator'],
  }),
  IN_PROGRESS: Object.freeze({
    PENDING_CONFIRMATION: ['authority_in_scope'],
    UNDER_REVIEW: ['moderator'],
  }),
  PENDING_CONFIRMATION: Object.freeze({
    VERIFIED_RESOLVED: ['system'],
    DISPUTED: ['eligible_citizen'],
    UNDER_REVIEW: ['moderator'],
  }),
  VERIFIED_RESOLVED: Object.freeze({
    REOPENED: ['eligible_citizen', 'authority_in_scope', 'moderator'],
    UNDER_REVIEW: ['moderator'],
  }),
  DISPUTED: Object.freeze({
    IN_PROGRESS: ['authority_in_scope', 'moderator'],
    UNDER_REVIEW: ['authority_in_scope', 'moderator'],
  }),
  REOPENED: Object.freeze({
    ACKNOWLEDGED: ['authority_in_scope'],
    IN_PROGRESS: ['authority_in_scope'],
    UNDER_REVIEW: ['moderator'],
  }),
  UNDER_REVIEW: Object.freeze({}),
});

function getTransitionTable() {
  return TRANSITION_TABLE;
}

function isEligibleCitizenForReport(user, report, { blockProposer = true } = {}) {
  if (!user || user.role !== 'user') return false;
  if (
    blockProposer &&
    report.resolution?.proposedBy &&
    String(report.resolution.proposedBy) === String(user.id)
  ) {
    return false;
  }
  const isReporter = report.createdBy && String(report.createdBy) === String(user.id);
  const isSameArea = user.areaId && String(user.areaId) === String(report.areaId);
  return Boolean(isReporter || isSameArea);
}

function classifyActorMatches(actor, report, allowedActorTypes) {
  if (actor.kind === 'system') {
    return allowedActorTypes.includes('system');
  }
  const user = actor.user;
  if (!user) return false;

  if (
    allowedActorTypes.includes('moderator') &&
    user.role === 'authority' &&
    user.authorityLevel === 'moderator'
  ) {
    return true;
  }

  if (
    allowedActorTypes.includes('authority_in_scope') &&
    user.role === 'authority' &&
    ['ward_officer', 'department_head', 'commissioner'].includes(user.authorityLevel) &&
    hasScope(user, { areaId: report.areaId, department: report.category })
  ) {
    return true;
  }

  if (
    allowedActorTypes.includes('eligible_citizen') &&
    isEligibleCitizenForReport(user, report)
  ) {
    return true;
  }

  return false;
}

function assertValidTransition(currentStatus, targetStatus, actor, report) {
  if (!REPORT_STATUSES.includes(targetStatus)) {
    throw badRequestError('INVALID_STATUS', `Unknown target status: ${targetStatus}`);
  }
  const allowedTargets = TRANSITION_TABLE[currentStatus] || {};
  const allowedActors = allowedTargets[targetStatus];
  if (!allowedActors) {
    throw badRequestError(
      'INVALID_STATUS_TRANSITION',
      `Transition from ${currentStatus} to ${targetStatus} is not allowed`
    );
  }
  if (!classifyActorMatches(actor, report, allowedActors)) {
    throw forbiddenError(
      `Actor is not permitted to transition report from ${currentStatus} to ${targetStatus}`
    );
  }
}

async function applyTransition({
  report,
  targetStatus,
  actor,
  reason = '',
  ip = null,
  extraReportSet = {},
}) {
  const oldStatus = report.status;
  assertValidTransition(oldStatus, targetStatus, actor, report);

  report.status = targetStatus;
  Object.assign(report, extraReportSet);
  await report.save();

  const actorRole =
    actor.kind === 'system'
      ? 'system'
      : actor.user.role === 'authority'
        ? actor.user.authorityLevel
        : actor.user.role;
  const actorId = actor.kind === 'system' ? null : actor.user.id;

  const historyEntry = await StatusHistory.create({
    reportId: report._id,
    oldStatus,
    newStatus: targetStatus,
    changedBy: actorId,
    actorRole,
    reason,
  });

  await recordAudit({
    actorId,
    action: 'REPORT_STATUS_CHANGED',
    targetType: 'Report',
    targetId: report._id,
    before: { status: oldStatus },
    after: { status: targetStatus, reason },
    ip,
  });

  if (report.createdBy && String(report.createdBy) !== String(actorId)) {
    await notificationService.createNotification({
      userId: report.createdBy,
      type: 'STATUS_CHANGED',
      title: `Report Status: ${targetStatus}`,
      message: `"${report.title}" changed from ${oldStatus} to ${targetStatus}.`,
      reportId: report._id,
    });
  }

  await notificationService.notifyAreaFollowers({
    areaId: report.areaId,
    excludeUserIds: [report.createdBy, actorId].filter(Boolean),
    type: 'STATUS_CHANGED',
    title: `Ward Issue Update: ${targetStatus}`,
    message: `"${report.title}" moved to ${targetStatus}.`,
    reportId: report._id,
  });

  return { report, historyEntry };
}

/**
 * Internal system transition REPORTED -> VALIDATED (wired to credibility engine in Phase 5).
 */
async function markReportValidated(reportId, reason = 'Credibility threshold reached') {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');
  if (report.status !== 'REPORTED') return report;

  const { report: updated } = await applyTransition({
    report,
    targetStatus: 'VALIDATED',
    actor: { kind: 'system' },
    reason,
  });
  return updated;
}

async function acknowledgeReport(reportId, user, reason = 'Acknowledged by authority', ip = null) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  const { report: updated } = await applyTransition({
    report,
    targetStatus: 'ACKNOWLEDGED',
    actor: { kind: 'user', user },
    reason,
    ip,
  });
  return updated;
}

async function postOfficialUpdate(
  reportId,
  user,
  { status = 'IN_PROGRESS', note },
  ip = null
) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  const { report: updated } = await applyTransition({
    report,
    targetStatus: status,
    actor: { kind: 'user', user },
    reason: note,
    ip,
  });
  return updated;
}

async function proposeResolution(reportId, user, completionNote, ip = null) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  assertValidTransition(
    report.status,
    'PENDING_CONFIRMATION',
    { kind: 'user', user },
    report
  );

  // Phase 6 rule: AFTER evidence is mandatory to propose closure.
  const hasAfterEvidence = await Evidence.exists({
    reportId: report._id,
    evidenceType: 'AFTER',
    isDeleted: false,
  });
  if (!hasAfterEvidence) {
    throw badRequestError(
      'AFTER_EVIDENCE_REQUIRED',
      'At least one AFTER evidence image is required before proposing resolution'
    );
  }

  const nextAttempt = (report.resolution?.attemptNumber || 0) + 1;
  report.resolution = {
    ...(report.resolution?.toObject ? report.resolution.toObject() : report.resolution),
    confidence: 0,
    mode: 'NONE',
    attemptNumber: nextAttempt,
    proposedBy: user.id,
    proposedAt: new Date(),
    verifiedBy: [],
  };

  const { report: updated } = await applyTransition({
    report,
    targetStatus: 'PENDING_CONFIRMATION',
    actor: { kind: 'user', user },
    reason: completionNote,
    ip,
  });
  return updated;
}

/**
 * Records a citizen confirmation vote and computes resolution.confidence
 * exclusively from confirmations and disputes (never from engagement).
 */
async function verifyResolution(reportId, user, note = 'Fix confirmed by resident', ip = null) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  if (report.status !== 'PENDING_CONFIRMATION') {
    throw badRequestError(
      'INVALID_STATUS_TRANSITION',
      `Cannot verify resolution when report status is ${report.status}`
    );
  }

  if (user.role !== 'user') {
    throw forbiddenError('Only eligible citizen accounts may confirm resolution');
  }
  if (
    report.resolution?.proposedBy &&
    String(report.resolution.proposedBy) === String(user.id)
  ) {
    throw forbiddenError('The authority who proposed closure cannot confirm it');
  }
  if (!isEligibleCitizenForReport(user, report)) {
    throw forbiddenError('Only eligible citizens in the report area may confirm resolution');
  }

  const attemptNumber = report.resolution?.attemptNumber || 1;

  // Idempotent one-vote-per-attempt check backed by unique index
  let newlyCreated = true;
  try {
    await ResolutionVote.create({
      reportId: report._id,
      userId: user.id,
      attemptNumber,
      vote: 'CONFIRM',
      reason: note,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      newlyCreated = false;
    } else {
      throw err;
    }
  }

  const votes = await ResolutionVote.find({
    reportId: report._id,
    attemptNumber,
  }).lean();

  const confirmations = votes.filter((v) => v.vote === 'CONFIRM');
  const disputes = votes.filter((v) => v.vote === 'DISPUTE');
  const confirmedUserIds = confirmations.map((v) => v.userId);

  report.resolution.verifiedBy = confirmedUserIds;

  // Count eligible citizen accounts in the area to decide SINGLE_CONFIRMED vs COMMUNITY_VERIFIED
  const eligibleUsersInArea = await User.countDocuments({
    role: 'user',
    approvalStatus: 'approved',
    $or: [
      { areaId: report.areaId },
      ...(report.createdBy ? [{ _id: report.createdBy }] : []),
    ],
  });

  const isReporter =
    report.createdBy && String(report.createdBy) === String(user.id);
  const lowPopulationArea =
    eligibleUsersInArea < workflowConfig.singleConfirmedThresholdUsers;

  if (disputes.length > 0) {
    report.resolution.confidence = 0;
    await report.save();
    return { report, newlyCreated, autoResolved: false };
  }

  if (confirmations.length >= workflowConfig.requiredConfirmations) {
    report.resolution.mode = 'COMMUNITY_VERIFIED';
    report.resolution.confidence = 1;
    await applyTransition({
      report,
      targetStatus: 'VERIFIED_RESOLVED',
      actor: { kind: 'system' },
      reason: `Community verified with ${confirmations.length} distinct citizen confirmations`,
      ip,
    });
    return { report, newlyCreated, autoResolved: true };
  }

  if (lowPopulationArea && isReporter && confirmations.length >= 1) {
    report.resolution.mode = 'SINGLE_CONFIRMED';
    report.resolution.confidence = 0.7;
    await applyTransition({
      report,
      targetStatus: 'VERIFIED_RESOLVED',
      actor: { kind: 'system' },
      reason: 'Confirmed by original reporter in low-population area (SINGLE_CONFIRMED)',
      ip,
    });
    return { report, newlyCreated, autoResolved: true };
  }

  report.resolution.confidence = Number(
    (confirmations.length / workflowConfig.requiredConfirmations).toFixed(2)
  );
  await report.save();
  return { report, newlyCreated, autoResolved: false };
}

async function disputeResolution(reportId, user, reason, ip = null) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  assertValidTransition(report.status, 'DISPUTED', { kind: 'user', user }, report);

  const attemptNumber = report.resolution?.attemptNumber || 1;
  await ResolutionVote.findOneAndUpdate(
    { reportId: report._id, userId: user.id, attemptNumber },
    { $set: { vote: 'DISPUTE', reason } },
    { upsert: true, new: true }
  );

  report.resolution.confidence = 0;
  const { report: updated } = await applyTransition({
    report,
    targetStatus: 'DISPUTED',
    actor: { kind: 'user', user },
    reason,
    ip,
  });

  if (report.resolution?.proposedBy) {
    await notificationService.createNotification({
      userId: report.resolution.proposedBy,
      type: 'DISPUTE_OPENED',
      title: 'Resolution Disputed',
      message: `A citizen disputed the proposed closure for "${report.title}": ${reason}`,
      reportId: report._id,
    });
  }

  return updated;
}

async function reopenReport(reportId, user, reason, ip = null) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  assertValidTransition(report.status, 'REOPENED', { kind: 'user', user }, report);

  // Preserve full previous resolution attempt snapshot before reopening
  const snapshot = {
    attemptNumber: report.resolution?.attemptNumber || 1,
    mode: report.resolution?.mode || 'NONE',
    confidence: report.resolution?.confidence || 0,
    proposedBy: report.resolution?.proposedBy || null,
    proposedAt: report.resolution?.proposedAt || null,
    verifiedBy: report.resolution?.verifiedBy || [],
    closedAt: report.updatedAt || new Date(),
    reopenedAt: new Date(),
    reopenReason: reason,
  };

  const previous = Array.isArray(report.resolution?.previousAttempts)
    ? report.resolution.previousAttempts
    : [];
  previous.push(snapshot);

  report.resolution.previousAttempts = previous;
  report.resolution.confidence = 0;
  report.resolution.mode = 'NONE';
  report.resolution.verifiedBy = [];

  const { report: updated } = await applyTransition({
    report,
    targetStatus: 'REOPENED',
    actor: { kind: 'user', user },
    reason,
    ip,
  });
  return updated;
}

async function getReportHistory(reportId) {
  const exists = await Report.exists({ _id: reportId });
  if (!exists) throw notFoundError('Report not found');

  const records = await StatusHistory.find({ reportId })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  // Public timeline: status, actorRole, time, reason — no private user identifiers
  return records.map((r) => ({
    id: String(r._id),
    status: r.newStatus,
    oldStatus: r.oldStatus,
    newStatus: r.newStatus,
    actorRole: r.actorRole,
    reason: r.reason,
    createdAt: r.createdAt,
  }));
}

async function getStalePendingConfirmations(now = new Date()) {
  const cutoff = new Date(
    now.getTime() - workflowConfig.pendingConfirmationStaleDays * 24 * 60 * 60 * 1000
  );
  return Report.find({
    status: 'PENDING_CONFIRMATION',
    'resolution.proposedAt': { $lte: cutoff },
  })
    .sort({ 'resolution.proposedAt': 1 })
    .lean();
}

module.exports = {
  TRANSITION_TABLE,
  getTransitionTable,
  isEligibleCitizenForReport,
  assertValidTransition,
  applyTransition,
  markReportValidated,
  acknowledgeReport,
  postOfficialUpdate,
  proposeResolution,
  verifyResolution,
  disputeResolution,
  reopenReport,
  getReportHistory,
  getStalePendingConfirmations,
};
