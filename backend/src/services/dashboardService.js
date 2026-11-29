const Area = require('../models/Area');
const { Report, REPORT_STATUSES } = require('../models/Report');
const { StatusHistory } = require('../models/StatusHistory');
const slaConfig = require('../config/slaConfig');
const { serializeReport } = require('../utils/serializers');
const { badRequestError, forbiddenError } = require('../utils/errors');

function computeMedian(numbers) {
  if (!numbers || numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val =
    sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid];
  return Math.round(val * 100) / 100;
}

/**
 * Ranked authority work queue scoped strictly to the user's assigned wards and departments.
 * Ranked by: credibility.score (desc), category severity (desc), age in hours (desc).
 */
async function getAuthorityQueue(user, now = new Date()) {
  if (user.role !== 'authority') {
    throw forbiddenError('Authority role required');
  }

  const filter = {
    status: { $ne: 'VERIFIED_RESOLVED' },
    isHidden: { $ne: true },
    mergedInto: null,
  };

  if (!['admin', 'moderator'].includes(user.authorityLevel)) {
    const areaIds = Array.isArray(user.scope?.areaIds) ? user.scope.areaIds : [];
    if (areaIds.length === 0) {
      return [];
    }
    filter.areaId = { $in: areaIds };
    if (Array.isArray(user.scope?.departments) && user.scope.departments.length > 0) {
      filter.category = { $in: user.scope.departments };
    }
  }

  const docs = await Report.find(filter)
    .populate('areaId', 'name city wardNumber')
    .populate('createdBy', 'name')
    .lean();

  const enriched = docs.map((doc) => {
    const ageHours = Math.max(
      0,
      (now.getTime() - new Date(doc.createdAt).getTime()) / (1000 * 60 * 60)
    );
    const severity = slaConfig.categorySeverity[doc.category] || 2;
    const needsAcknowledgement = ['REPORTED', 'VALIDATED'].includes(doc.status);
    const ackSlaRemainingHours = needsAcknowledgement
      ? Number((slaConfig.ACK_SLA_HOURS - ageHours).toFixed(2))
      : null;
    const resolveSlaRemainingHours = Number(
      (slaConfig.RESOLVE_SLA_DAYS * 24 - ageHours).toFixed(2)
    );

    return {
      ...serializeReport(doc),
      sla: {
        ageHours: Number(ageHours.toFixed(2)),
        severity,
        needsAcknowledgement,
        ackSlaRemainingHours,
        resolveSlaRemainingHours,
        escalationsSent: doc.escalationsSent || [],
      },
    };
  });

  enriched.sort((a, b) => {
    const credDiff = (b.credibility?.score ?? 0) - (a.credibility?.score ?? 0);
    if (credDiff !== 0) return credDiff;
    const sevDiff = b.sla.severity - a.sla.severity;
    if (sevDiff !== 0) return sevDiff;
    return b.sla.ageHours - a.sla.ageHours;
  });

  return enriched;
}

/**
 * Public ward scorecard computed from indexed Report {areaId, status} and
 * StatusHistory {reportId, createdAt} queries. Returns aggregates only, zero personal data.
 */
async function getPublicScorecard(areaId) {
  if (!areaId) {
    throw badRequestError('AREA_ID_REQUIRED', 'areaId query parameter is required');
  }
  const area = await Area.findById(areaId).lean();
  if (!area) {
    throw badRequestError('INVALID_AREA', 'Specified areaId does not exist');
  }

  // Indexed query: Report { areaId: 1, status: 1 }
  const reports = await Report.find({
    areaId,
    isHidden: { $ne: true },
    mergedInto: null,
  })
    .select('_id status resolution createdAt')
    .lean();

  const countsByStatus = {};
  for (const s of REPORT_STATUSES) countsByStatus[s] = 0;
  for (const r of reports) {
    countsByStatus[r.status] = (countsByStatus[r.status] || 0) + 1;
  }

  const reportIds = reports.map((r) => r._id);
  const reportMap = new Map(reports.map((r) => [String(r._id), r]));

  // Indexed query: StatusHistory { reportId: 1, createdAt: 1 }
  const histories =
    reportIds.length > 0
      ? await StatusHistory.find({ reportId: { $in: reportIds } })
          .sort({ reportId: 1, createdAt: 1 })
          .select('reportId newStatus createdAt')
          .lean()
      : [];

  const firstAckAt = new Map();
  const resolvedAt = new Map();
  const everResolvedIds = new Set();
  const reopenedIds = new Set();

  for (const h of histories) {
    const rid = String(h.reportId);
    if (h.newStatus === 'ACKNOWLEDGED' && !firstAckAt.has(rid)) {
      firstAckAt.set(rid, new Date(h.createdAt));
    }
    if (h.newStatus === 'VERIFIED_RESOLVED') {
      resolvedAt.set(rid, new Date(h.createdAt));
      everResolvedIds.add(rid);
    }
    if (h.newStatus === 'REOPENED') {
      reopenedIds.add(rid);
    }
  }

  const ackHours = [];
  const resolveHours = [];
  let neverAcknowledgedCount = 0;

  for (const r of reports) {
    const rid = String(r._id);
    const createdMs = new Date(r.createdAt).getTime();

    if (firstAckAt.has(rid)) {
      ackHours.push(Math.max(0, (firstAckAt.get(rid).getTime() - createdMs) / 3600000));
    } else if (['REPORTED', 'VALIDATED'].includes(r.status)) {
      neverAcknowledgedCount += 1;
    }

    if (resolvedAt.has(rid)) {
      resolveHours.push(
        Math.max(0, (resolvedAt.get(rid).getTime() - createdMs) / 3600000)
      );
    }
  }

  const resolvedReports = reports.filter((r) => r.status === 'VERIFIED_RESOLVED');
  const citizenConfirmedCount = resolvedReports.filter(
    (r) =>
      Array.isArray(r.resolution?.verifiedBy) && r.resolution.verifiedBy.length > 0
  ).length;

  const totalReports = reports.length;
  const reopenDenominator = everResolvedIds.size || 0;

  return {
    area: {
      id: String(area._id),
      name: area.name,
      city: area.city,
      wardNumber: area.wardNumber,
    },
    totalReports,
    medianTimeToAckHours: computeMedian(ackHours),
    medianTimeToResolutionHours: computeMedian(resolveHours),
    reopenRate:
      reopenDenominator > 0
        ? Math.round((reopenedIds.size / reopenDenominator) * 10000) / 10000
        : 0,
    neverAcknowledgedShare:
      totalReports > 0
        ? Math.round((neverAcknowledgedCount / totalReports) * 10000) / 10000
        : 0,
    citizenConfirmedShare:
      resolvedReports.length > 0
        ? Math.round((citizenConfirmedCount / resolvedReports.length) * 10000) / 10000
        : 0,
    countsByStatus,
  };
}

/**
 * Stakeholder analytics strictly limited to the user's approved scope.areaIds.
 * Returns aggregates only (and optional CSV export) — zero personal data or exact coordinates.
 */
async function getStakeholderAnalytics(user, { areaId, format } = {}) {
  if (user.role !== 'stakeholder') {
    throw forbiddenError('Stakeholder role required');
  }

  const approvedAreaIds = Array.isArray(user.scope?.areaIds)
    ? user.scope.areaIds.map(String)
    : [];

  if (areaId && !approvedAreaIds.includes(String(areaId))) {
    throw forbiddenError('Requested area is outside your approved stakeholder scope');
  }

  const targetAreaIds = areaId ? [String(areaId)] : approvedAreaIds;
  if (targetAreaIds.length === 0) {
    const empty = {
      approvedAreaIds: [],
      trendsByCategory: [],
      trendsByWard: [],
      openVsResolved: { open: 0, resolved: 0 },
      averageResolutionHours: null,
    };
    return format === 'csv'
      ? { csv: 'wardNumber,wardName,category,openCount,resolvedCount,avgResolutionHours\n' }
      : empty;
  }

  const [areas, reports] = await Promise.all([
    Area.find({ _id: { $in: targetAreaIds } }).lean(),
    Report.find({
      areaId: { $in: targetAreaIds },
      isHidden: { $ne: true },
      mergedInto: null,
    })
      .select('_id areaId category status createdAt')
      .lean(),
  ]);

  const areaMap = new Map(areas.map((a) => [String(a._id), a]));
  const reportIds = reports.map((r) => r._id);
  const histories =
    reportIds.length > 0
      ? await StatusHistory.find({
          reportId: { $in: reportIds },
          newStatus: 'VERIFIED_RESOLVED',
        })
          .select('reportId createdAt')
          .lean()
      : [];
  const resolvedMap = new Map(
    histories.map((h) => [String(h.reportId), new Date(h.createdAt)])
  );

  const byCategory = {};
  const byWard = {};
  const csvBuckets = {};
  let openCount = 0;
  let resolvedCount = 0;
  const resolveHoursAll = [];

  for (const r of reports) {
    const aid = String(r.areaId);
    const ward = areaMap.get(aid);
    const isResolved = r.status === 'VERIFIED_RESOLVED';
    if (isResolved) resolvedCount += 1;
    else openCount += 1;

    byCategory[r.category] = (byCategory[r.category] || 0) + 1;
    byWard[aid] = byWard[aid] || {
      areaId: aid,
      wardNumber: ward?.wardNumber ?? null,
      wardName: ward?.name ?? 'Ward',
      open: 0,
      resolved: 0,
    };
    if (isResolved) byWard[aid].resolved += 1;
    else byWard[aid].open += 1;

    const bucketKey = `${aid}:${r.category}`;
    csvBuckets[bucketKey] = csvBuckets[bucketKey] || {
      wardNumber: ward?.wardNumber ?? '',
      wardName: ward?.name ?? '',
      category: r.category,
      openCount: 0,
      resolvedCount: 0,
      resHours: [],
    };
    if (isResolved) csvBuckets[bucketKey].resolvedCount += 1;
    else csvBuckets[bucketKey].openCount += 1;

    if (resolvedMap.has(String(r._id))) {
      const hrs = Math.max(
        0,
        (resolvedMap.get(String(r._id)).getTime() - new Date(r.createdAt).getTime()) /
          3600000
      );
      resolveHoursAll.push(hrs);
      csvBuckets[bucketKey].resHours.push(hrs);
    }
  }

  if (format === 'csv') {
    const header =
      'wardNumber,wardName,category,openCount,resolvedCount,avgResolutionHours';
    const lines = Object.values(csvBuckets).map((b) => {
      const avg =
        b.resHours.length > 0
          ? (b.resHours.reduce((s, v) => s + v, 0) / b.resHours.length).toFixed(2)
          : '';
      const safeName = String(b.wardName).replace(/"/g, '""');
      return `${b.wardNumber},"${safeName}",${b.category},${b.openCount},${b.resolvedCount},${avg}`;
    });
    return { csv: `${header}\n${lines.join('\n')}\n` };
  }

  const averageResolutionHours =
    resolveHoursAll.length > 0
      ? Math.round(
          (resolveHoursAll.reduce((s, v) => s + v, 0) / resolveHoursAll.length) * 100
        ) / 100
      : null;

  return {
    approvedAreaIds: targetAreaIds,
    trendsByCategory: Object.entries(byCategory).map(([category, count]) => ({
      category,
      count,
    })),
    trendsByWard: Object.values(byWard),
    openVsResolved: { open: openCount, resolved: resolvedCount },
    averageResolutionHours,
  };
}

module.exports = {
  computeMedian,
  getAuthorityQueue,
  getPublicScorecard,
  getStakeholderAnalytics,
};
