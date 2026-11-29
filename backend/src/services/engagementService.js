const mongoose = require('mongoose');
const { Engagement } = require('../models/Engagement');
const Comment = require('../models/Comment');
const { Report } = require('../models/Report');
const rankingConfig = require('../config/rankingConfig');
const { notFoundError } = require('../utils/errors');

function sanitizeCommentBody(raw) {
  // Strip ASCII control characters while preserving printable text (XSS is prevented on output).
  return String(raw).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

/**
 * Flags a report if supports arrive in an unusual burst within the configured window.
 * Stores an anti-brigading flag only; never removes records or alters credibility/resolution.
 */
async function checkAndFlagSupportBurst(reportId, now = new Date()) {
  const { burstWindowMinutes, burstThreshold } = rankingConfig.antiBrigading;
  const windowStart = new Date(now.getTime() - burstWindowMinutes * 60 * 1000);
  const recentCount = await Engagement.countDocuments({
    reportId,
    type: 'SUPPORT',
    createdAt: { $gte: windowStart },
  });

  if (recentCount >= burstThreshold) {
    await Report.updateOne(
      { _id: reportId },
      {
        $set: {
          'antiBrigading.burstFlagged': true,
          'antiBrigading.burstFlaggedAt': now,
          'antiBrigading.burstCount': recentCount,
        },
      }
    );
    return { flagged: true, recentCount };
  }

  return { flagged: false, recentCount };
}

async function syncReportEngagementCounts(reportId) {
  const [supportCount, shareCount, commentCount] = await Promise.all([
    Engagement.countDocuments({ reportId, type: 'SUPPORT' }),
    Engagement.countDocuments({ reportId, type: 'SHARE' }),
    Comment.countDocuments({ reportId, isHidden: false }),
  ]);

  // Derived counters only; credibility and resolution fields are never touched here.
  const updated = await Report.findByIdAndUpdate(
    reportId,
    {
      $set: {
        'engagement.supportCount': supportCount,
        'engagement.shareCount': shareCount,
        'engagement.commentCount': commentCount,
      },
    },
    { new: true }
  ).lean();

  return updated ? updated.engagement : { supportCount, shareCount, commentCount };
}

async function addSupport(reportId, userId) {
  const exists = await Report.exists({ _id: reportId });
  if (!exists) {
    throw notFoundError('Report not found');
  }

  let newlyCreated = true;
  try {
    await Engagement.create({ reportId, userId, type: 'SUPPORT' });
  } catch (err) {
    if (err && err.code === 11000) {
      newlyCreated = false;
    } else {
      throw err;
    }
  }

  const engagement = await syncReportEngagementCounts(reportId);
  const burst = newlyCreated ? await checkAndFlagSupportBurst(reportId) : { flagged: false };

  return {
    reportId: String(reportId),
    supported: true,
    newlyCreated,
    burstFlagged: burst.flagged,
    engagement,
  };
}

async function removeSupport(reportId, userId) {
  const exists = await Report.exists({ _id: reportId });
  if (!exists) {
    throw notFoundError('Report not found');
  }

  const del = await Engagement.deleteOne({ reportId, userId, type: 'SUPPORT' });
  const engagement = await syncReportEngagementCounts(reportId);

  return {
    reportId: String(reportId),
    supported: false,
    removed: del.deletedCount > 0,
    engagement,
  };
}

async function addComment(reportId, userId, body) {
  const exists = await Report.exists({ _id: reportId });
  if (!exists) {
    throw notFoundError('Report not found');
  }

  const sanitized = sanitizeCommentBody(body);
  const comment = await Comment.create({
    reportId,
    userId,
    body: sanitized,
  });

  await comment.populate('userId', 'name');
  const engagement = await syncReportEngagementCounts(reportId);

  return {
    comment: {
      id: String(comment._id),
      reportId: String(comment.reportId),
      authorName:
        comment.userId && typeof comment.userId === 'object' && comment.userId.name
          ? comment.userId.name
          : 'Citizen',
      body: comment.body,
      createdAt: comment.createdAt,
    },
    engagement,
  };
}

async function listComments(reportId, { page = 1, limit = 20 }) {
  const exists = await Report.exists({ _id: reportId });
  if (!exists) {
    throw notFoundError('Report not found');
  }

  const filter = { reportId, isHidden: false };
  const total = await Comment.countDocuments(filter);
  let query = Comment.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit);

  if (mongoose.modelNames().includes('User')) {
    query = query.populate('userId', 'name');
  }

  const docs = await query.lean();

  const items = docs.map((doc) => ({
    id: String(doc._id),
    reportId: String(doc.reportId),
    authorName:
      doc.userId && typeof doc.userId === 'object' && doc.userId.name
        ? doc.userId.name
        : 'Citizen',
    body: doc.body,
    createdAt: doc.createdAt,
  }));

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
    },
  };
}

async function addShare(reportId, userId) {
  const exists = await Report.exists({ _id: reportId });
  if (!exists) {
    throw notFoundError('Report not found');
  }

  let newlyCreated = true;
  try {
    await Engagement.create({ reportId, userId, type: 'SHARE' });
  } catch (err) {
    if (err && err.code === 11000) {
      newlyCreated = false;
    } else {
      throw err;
    }
  }

  const engagement = await syncReportEngagementCounts(reportId);

  return {
    reportId: String(reportId),
    shared: true,
    newlyCreated,
    engagement,
  };
}

/**
 * Recomputes all report engagement counters from stored Engagement and Comment records,
 * reports mismatches, and repairs any drifted counters.
 */
async function reconcileAllEngagement() {
  const reports = await Report.find({}, { _id: 1, engagement: 1 }).lean();
  const mismatches = [];

  for (const report of reports) {
    const [expectedSupport, expectedShare, expectedComment] = await Promise.all([
      Engagement.countDocuments({ reportId: report._id, type: 'SUPPORT' }),
      Engagement.countDocuments({ reportId: report._id, type: 'SHARE' }),
      Comment.countDocuments({ reportId: report._id, isHidden: false }),
    ]);

    const current = report.engagement || { supportCount: 0, commentCount: 0, shareCount: 0 };
    if (
      current.supportCount !== expectedSupport ||
      current.commentCount !== expectedComment ||
      current.shareCount !== expectedShare
    ) {
      mismatches.push({
        reportId: String(report._id),
        stored: {
          supportCount: current.supportCount,
          commentCount: current.commentCount,
          shareCount: current.shareCount,
        },
        actual: {
          supportCount: expectedSupport,
          commentCount: expectedComment,
          shareCount: expectedShare,
        },
      });

      await Report.updateOne(
        { _id: report._id },
        {
          $set: {
            'engagement.supportCount': expectedSupport,
            'engagement.commentCount': expectedComment,
            'engagement.shareCount': expectedShare,
          },
        }
      );
    }
  }

  return {
    totalReports: reports.length,
    mismatchesFound: mismatches.length,
    mismatches,
  };
}

module.exports = {
  sanitizeCommentBody,
  checkAndFlagSupportBurst,
  syncReportEngagementCounts,
  addSupport,
  removeSupport,
  addComment,
  listComments,
  addShare,
  reconcileAllEngagement,
};
