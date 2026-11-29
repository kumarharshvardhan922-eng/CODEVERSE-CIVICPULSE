const crypto = require('crypto');
const mongoose = require('mongoose');
const { Report } = require('../models/Report');
const { Validation } = require('../models/Validation');
const { User } = require('../models/User');
const credibilityConfig = require('../config/credibilityConfig');
const workflowService = require('./workflowService');
const notificationService = require('./notificationService');
const {
  badRequestError,
  forbiddenError,
  notFoundError,
} = require('../utils/errors');

function hashIp(ip) {
  if (!ip) return null;
  return crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16);
}

/**
 * Pure credibility score calculation in [0, 1]:
 *   score = 0.35*E + 0.40*V + 0.15*T + 0.10*P
 * When P is null (no location data), P is excluded and the remaining weights are
 * renormalized so they continue to sum to 1.0.
 */
function computeCredibilityScore({ E, V, T, P = null }) {
  const { weights } = credibilityConfig;
  let raw;
  if (P === null || P === undefined) {
    const sum = weights.E + weights.V + weights.T;
    raw = (weights.E * E + weights.V * V + weights.T * T) / sum;
  } else {
    raw = weights.E * E + weights.V * V + weights.T * T + weights.P * P;
  }
  return Math.round(Math.min(1, Math.max(0, raw)) * 10000) / 10000;
}

/**
 * Computes evidence score E in [0, 1].
 * In Phase 5 (before Evidence uploads are wired in Phase 6), falls back to
 * share of non-empty required fields * 0.5 ("unreviewed" baseline).
 */
async function computeEvidenceScore(report) {
  if (mongoose.modelNames().includes('Evidence')) {
    const Evidence = mongoose.model('Evidence');
    const items = await Evidence.find({
      reportId: report._id,
      isDeleted: { $ne: true },
    }).lean();

    if (items.length > 0) {
      let totalChecks = 0;
      let passedChecks = 0;
      for (const item of items) {
        const checks = item.checks || {};
        totalChecks += 4;
        if (checks.validType) passedChecks += 1;
        if (checks.sizeOk) passedChecks += 1;
        if (checks.metadataStripped) passedChecks += 1;
        if (!checks.duplicateOfEvidenceId) passedChecks += 1;
      }
      return totalChecks > 0 ? passedChecks / totalChecks : 0.5;
    }
  }

  const requiredFields = [
    report.title,
    report.description,
    report.category,
    report.areaId,
  ];
  const nonEmptyCount = requiredFields.filter(Boolean).length;
  const fieldShare = nonEmptyCount / requiredFields.length;
  return Number((fieldShare * 0.5).toFixed(4));
}

function computeTimeSpreadScore(confirmations, now = new Date()) {
  if (!confirmations || confirmations.length === 0) return 0;
  if (confirmations.length === 1) return 0.2;

  const hasBurstFlag = confirmations.some((v) => v.integrityFlags?.burstFlagged);
  if (hasBurstFlag) return 0.1;

  const times = confirmations
    .map((v) => new Date(v.createdAt).getTime())
    .sort((a, b) => a - b);
  const spanMs = times[times.length - 1] - times[0];
  const spanMinutes = spanMs / (1000 * 60);

  if (spanMinutes < credibilityConfig.burstWindowMinutes) {
    return 0.1;
  }
  const spanHours = spanMinutes / 60;
  if (spanHours >= 12) return 1.0;
  if (spanHours >= 1) return Number((0.4 + 0.6 * Math.min(1, spanHours / 12)).toFixed(4));
  return 0.25;
}

function getValidatorWeight(validation) {
  const flags = validation.integrityFlags || {};
  if (flags.rateFlagged || flags.burstFlagged || flags.sameIpClusterFlagged) {
    return credibilityConfig.flaggedVoteWeight;
  }
  if (flags.newAccountFlagged) {
    return credibilityConfig.newAccountWeight;
  }
  return 1.0;
}

async function recalculateCredibility(reportId, now = new Date()) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  const validations = await Validation.find({ reportId: report._id }).lean();
  const confirmations = validations.filter((v) => v.kind === 'CONFIRMS_ISSUE');
  const disputes = validations.filter((v) => v.kind === 'DISPUTES_ISSUE');

  const E = await computeEvidenceScore(report);

  const confirmWeight = confirmations.reduce(
    (sum, v) => sum + getValidatorWeight(v),
    0
  );
  const disputeWeight = disputes.reduce(
    (sum, v) => sum + getValidatorWeight(v),
    0
  );

  const V = Math.min(1, confirmWeight / credibilityConfig.minUniqueValidators);
  const T = computeTimeSpreadScore(confirmations, now);
  const P =
    report.location &&
    Array.isArray(report.location.coordinates) &&
    report.location.coordinates.length === 2
      ? 0.65
      : null;

  const score = computeCredibilityScore({ E, V, T, P });

  let state = 'UNREVIEWED';
  if (disputes.length > 0 && disputeWeight > confirmWeight) {
    state = 'DISPUTED';
  } else if (
    score >= credibilityConfig.supportedScoreThreshold &&
    confirmations.length >= credibilityConfig.minUniqueValidators
  ) {
    state = 'SUPPORTED';
  }

  report.credibility = { score, state };
  await report.save();

  if (state === 'SUPPORTED' && report.status === 'REPORTED') {
    await workflowService.markReportValidated(
      report._id,
      `Credibility reached SUPPORTED (score=${score})`
    );
  }

  return {
    credibility: report.credibility,
    components: { E, V, T, P },
  };
}

async function submitValidation(reportId, user, kind, ip = null) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  if (user.role !== 'user') {
    throw forbiddenError('Only citizen accounts may validate reports');
  }
  if (report.createdBy && String(report.createdBy) === String(user.id)) {
    throw forbiddenError('Reporters cannot validate their own report');
  }
  if (!user.areaId || String(user.areaId) !== String(report.areaId)) {
    throw forbiddenError('Only signed-in citizens in the same area may validate this report');
  }

  const userDoc = await User.findById(user.id).lean();
  if (!userDoc) throw badRequestError('USER_NOT_FOUND', 'User account not found');

  const now = new Date();
  const accountAgeDays =
    (now.getTime() - new Date(userDoc.createdAt).getTime()) / (1000 * 60 * 60 * 24);
  const newAccountFlagged = accountAgeDays < credibilityConfig.newAccountAgeDays;

  const rapidWindowStart = new Date(
    now.getTime() - credibilityConfig.perUserRapidWindowMinutes * 60 * 1000
  );
  const userRecentCount = await Validation.countDocuments({
    userId: user.id,
    createdAt: { $gte: rapidWindowStart },
  });
  const rateFlagged = userRecentCount >= credibilityConfig.perUserRapidThreshold;

  const burstWindowStart = new Date(
    now.getTime() - credibilityConfig.burstWindowMinutes * 60 * 1000
  );
  const reportRecentCount = await Validation.countDocuments({
    reportId: report._id,
    createdAt: { $gte: burstWindowStart },
  });
  const burstFlagged = reportRecentCount + 1 >= credibilityConfig.burstCountThreshold;

  const ipHash = hashIp(ip);
  let sameIpClusterFlagged = false;
  if (ipHash) {
    const sameIpCount = await Validation.countDocuments({
      reportId: report._id,
      ipHash,
      userId: { $ne: user.id },
    });
    sameIpClusterFlagged =
      sameIpCount + 1 >= credibilityConfig.sameIpClusterThreshold;
  }

  const integrityFlags = {
    rateFlagged,
    burstFlagged,
    sameIpClusterFlagged,
    newAccountFlagged,
  };

  // Upsert enforces one validation per user per report; flags are stored, never silently deleted.
  const existing = await Validation.findOne({ reportId: report._id, userId: user.id });
  let newlyCreated = false;
  if (!existing) {
    await Validation.create({
      reportId: report._id,
      userId: user.id,
      kind,
      ipHash,
      integrityFlags,
    });
    newlyCreated = true;
  } else {
    existing.kind = kind;
    existing.integrityFlags = {
      rateFlagged: existing.integrityFlags.rateFlagged || rateFlagged,
      burstFlagged: existing.integrityFlags.burstFlagged || burstFlagged,
      sameIpClusterFlagged:
        existing.integrityFlags.sameIpClusterFlagged || sameIpClusterFlagged,
      newAccountFlagged: existing.integrityFlags.newAccountFlagged || newAccountFlagged,
    };
    await existing.save();
  }

  if (sameIpClusterFlagged && ipHash) {
    await Validation.updateMany(
      { reportId: report._id, ipHash },
      { $set: { 'integrityFlags.sameIpClusterFlagged': true } }
    );
  }
  if (burstFlagged) {
    await Validation.updateMany(
      { reportId: report._id, createdAt: { $gte: burstWindowStart } },
      { $set: { 'integrityFlags.burstFlagged': true } }
    );
  }

  const result = await recalculateCredibility(report._id, now);

  if (newlyCreated && report.createdBy) {
    await notificationService.createNotification({
      userId: report.createdBy,
      type: 'VALIDATION_RECEIVED',
      title: 'New Community Validation',
      message: `Your report "${report.title}" received a ${kind} validation.`,
      reportId: report._id,
    });
  }

  return {
    reportId: String(report._id),
    kind,
    newlyCreated,
    integrityFlags,
    credibility: result.credibility,
    components: result.components,
  };
}

module.exports = {
  computeCredibilityScore,
  computeEvidenceScore,
  computeTimeSpreadScore,
  getValidatorWeight,
  recalculateCredibility,
  submitValidation,
};
