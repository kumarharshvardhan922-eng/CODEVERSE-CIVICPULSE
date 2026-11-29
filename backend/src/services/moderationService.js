const { Report } = require('../models/Report');
const { Engagement } = require('../models/Engagement');
const { Flag } = require('../models/Flag');
const Endorsement = require('../models/Endorsement');
const { StatusHistory } = require('../models/StatusHistory');
const credibilityConfig = require('../config/credibilityConfig');
const workflowService = require('./workflowService');
const engagementService = require('./engagementService');
const { recordAudit } = require('./auditService');
const { computeTextSimilarity } = require('../utils/similarity');
const {
  badRequestError,
  forbiddenError,
  notFoundError,
} = require('../utils/errors');

async function findPotentialDuplicates({
  areaId,
  category,
  title,
  description,
  excludeReportId = null,
}) {
  const cutoff = new Date(
    Date.now() - credibilityConfig.duplicateWindowDays * 24 * 60 * 60 * 1000
  );
  const query = {
    areaId,
    category,
    createdAt: { $gte: cutoff },
    mergedInto: null,
    isHidden: false,
  };
  if (excludeReportId) {
    query._id = { $ne: excludeReportId };
  }

  const candidates = await Report.find(query)
    .select('title description category status createdAt')
    .limit(50)
    .lean();

  const sourceText = `${title} ${description}`;
  return candidates
    .map((c) => ({
      id: String(c._id),
      title: c.title,
      status: c.status,
      similarity: computeTextSimilarity(sourceText, `${c.title} ${c.description}`),
      createdAt: c.createdAt,
    }))
    .filter((c) => c.similarity >= credibilityConfig.duplicateSimilarityThreshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 5);
}

async function suggestDuplicatesForReport(reportId) {
  const report = await Report.findById(reportId).lean();
  if (!report) throw notFoundError('Report not found');

  return findPotentialDuplicates({
    areaId: report.areaId,
    category: report.category,
    title: report.title,
    description: report.description,
    excludeReportId: report._id,
  });
}

/**
 * Merges a duplicate report into a primary report (moderator only).
 * Carries over unique SUPPORT engagements (deduplicated by userId) and NEVER
 * carries over validations or inflates credibility.
 */
async function mergeDuplicateReport(
  primaryId,
  duplicateReportId,
  moderatorUser,
  reason = 'Merged duplicate report',
  ip = null
) {
  if (String(primaryId) === String(duplicateReportId)) {
    throw badRequestError('INVALID_MERGE', 'Cannot merge a report into itself');
  }

  const [primary, duplicate] = await Promise.all([
    Report.findById(primaryId),
    Report.findById(duplicateReportId),
  ]);

  if (!primary || !duplicate) {
    throw notFoundError('Primary or duplicate report not found');
  }
  if (duplicate.mergedInto) {
    throw badRequestError('ALREADY_MERGED', 'Duplicate report has already been merged');
  }

  const dupSupports = await Engagement.find({
    reportId: duplicate._id,
    type: 'SUPPORT',
  }).lean();

  let carriedOverCount = 0;
  for (const sup of dupSupports) {
    try {
      await Engagement.create({
        reportId: primary._id,
        userId: sup.userId,
        type: 'SUPPORT',
      });
      carriedOverCount += 1;
    } catch (err) {
      if (!err || err.code !== 11000) throw err;
    }
  }

  const updatedEngagement = await engagementService.syncReportEngagementCounts(
    primary._id
  );

  duplicate.mergedInto = primary._id;
  await duplicate.save();

  await recordAudit({
    actorId: moderatorUser.id,
    action: 'REPORT_MERGED',
    targetType: 'Report',
    targetId: duplicate._id,
    before: { mergedInto: null },
    after: {
      mergedInto: String(primary._id),
      carriedOverSupports: carriedOverCount,
      reason,
    },
    ip,
  });

  return {
    primaryId: String(primary._id),
    duplicateId: String(duplicate._id),
    carriedOverSupports: carriedOverCount,
    primaryEngagement: updatedEngagement,
  };
}

async function flagReport(reportId, user, { reason, details = '' }, ip = null) {
  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  let newlyCreated = true;
  let flagDoc;
  try {
    flagDoc = await Flag.create({
      reportId: report._id,
      userId: user.id,
      reason,
      details,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      newlyCreated = false;
      flagDoc = await Flag.findOne({ reportId: report._id, userId: user.id });
    } else {
      throw err;
    }
  }

  await recordAudit({
    actorId: user.id,
    action: 'REPORT_FLAGGED',
    targetType: 'Report',
    targetId: report._id,
    after: { reason, newlyCreated },
    ip,
  });

  return {
    id: String(flagDoc._id),
    reportId: String(flagDoc.reportId),
    reason: flagDoc.reason,
    status: flagDoc.status,
    newlyCreated,
  };
}

async function getModerationQueue() {
  const [openFlags, underReviewReports, stalePendingReports] = await Promise.all([
    Flag.find({ status: 'open' })
      .sort({ createdAt: -1 })
      .populate('reportId', 'title category status areaId isHidden')
      .lean(),
    Report.find({ status: 'UNDER_REVIEW' })
      .select('title category status areaId isHidden createdAt')
      .sort({ updatedAt: -1 })
      .lean(),
    workflowService.getStalePendingConfirmations(),
  ]);

  return {
    flaggedItems: openFlags.map((f) => ({
      flagId: String(f._id),
      reportId: f.reportId?._id ? String(f.reportId._id) : String(f.reportId),
      reportTitle: f.reportId?.title || null,
      reportStatus: f.reportId?.status || null,
      isHidden: Boolean(f.reportId?.isHidden),
      reason: f.reason,
      details: f.details,
      createdAt: f.createdAt,
    })),
    underReviewReports: underReviewReports.map((r) => ({
      id: String(r._id),
      title: r.title,
      category: r.category,
      status: r.status,
      isHidden: Boolean(r.isHidden),
      createdAt: r.createdAt,
    })),
    stalePendingConfirmations: stalePendingReports.map((r) => ({
      id: String(r._id),
      title: r.title,
      proposedAt: r.resolution?.proposedAt || null,
    })),
  };
}

async function decideModeration(
  reportId,
  moderatorUser,
  { decision, reason },
  ip = null
) {
  if (
    moderatorUser.role !== 'authority' ||
    moderatorUser.authorityLevel !== 'moderator'
  ) {
    throw forbiddenError('Moderator authority required');
  }

  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  const beforeState = {
    status: report.status,
    isHidden: report.isHidden,
    removedReason: report.removedReason,
  };

  if (decision === 'dismiss') {
    await Flag.updateMany(
      { reportId: report._id, status: 'open' },
      { $set: { status: 'dismissed' } }
    );
  } else if (decision === 'remove_content') {
    report.isHidden = true;
    report.removedReason = reason;
    await report.save();
    await Flag.updateMany(
      { reportId: report._id, status: 'open' },
      { $set: { status: 'actioned' } }
    );
  } else if (decision === 'set_under_review') {
    if (report.status !== 'UNDER_REVIEW') {
      await workflowService.applyTransition({
        report,
        targetStatus: 'UNDER_REVIEW',
        actor: { kind: 'user', user: moderatorUser },
        reason,
        ip,
      });
    }
    await Flag.updateMany(
      { reportId: report._id, status: 'open' },
      { $set: { status: 'actioned' } }
    );
  } else if (decision === 'restore') {
    const oldStatus = report.status;
    report.isHidden = false;
    report.removedReason = null;
    if (report.status === 'UNDER_REVIEW') {
      report.status = 'REPORTED';
      await StatusHistory.create({
        reportId: report._id,
        oldStatus,
        newStatus: 'REPORTED',
        changedBy: moderatorUser.id,
        actorRole: 'moderator',
        reason: `Restored by moderator: ${reason}`,
      });
    }
    await report.save();
    await Flag.updateMany(
      { reportId: report._id, status: 'open' },
      { $set: { status: 'dismissed' } }
    );
  }

  await recordAudit({
    actorId: moderatorUser.id,
    action: `MODERATION_${decision.toUpperCase()}`,
    targetType: 'Report',
    targetId: report._id,
    before: beforeState,
    after: {
      status: report.status,
      isHidden: report.isHidden,
      removedReason: report.removedReason,
      reason,
    },
    ip,
  });

  return {
    reportId: String(report._id),
    decision,
    status: report.status,
    isHidden: report.isHidden,
  };
}

async function endorseReport(reportId, user, note = '', ip = null) {
  if (user.role !== 'stakeholder') {
    throw forbiddenError('Only verified stakeholder accounts may endorse reports');
  }

  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  const orgName = user.organization?.name || user.name;
  const orgType = user.organization?.type || 'Organisation';

  let newlyCreated = true;
  try {
    await Endorsement.create({
      reportId: report._id,
      userId: user.id,
      organizationName: orgName,
      organizationType: orgType,
      note,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      newlyCreated = false;
    } else {
      throw err;
    }
  }

  const allEndorsements = await Endorsement.find({ reportId: report._id })
    .sort({ createdAt: 1 })
    .lean();

  // Displayed publicly as "endorsed by organisation X"; NEVER alters credibility V.
  report.endorsements = allEndorsements.map((e) => ({
    organizationName: e.organizationName,
    organizationType: e.organizationType,
    note: e.note,
    createdAt: e.createdAt,
  }));
  await report.save();

  await recordAudit({
    actorId: user.id,
    action: 'REPORT_ENDORSED',
    targetType: 'Report',
    targetId: report._id,
    after: { organizationName: orgName, newlyCreated },
    ip,
  });

  return {
    reportId: String(report._id),
    newlyCreated,
    endorsements: report.endorsements,
    credibility: report.credibility,
  };
}

module.exports = {
  findPotentialDuplicates,
  suggestDuplicatesForReport,
  mergeDuplicateReport,
  flagReport,
  getModerationQueue,
  decideModeration,
  endorseReport,
};
