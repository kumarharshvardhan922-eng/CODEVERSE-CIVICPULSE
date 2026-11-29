const rankingConfig = require('../config/rankingConfig');

/**
 * Computes prominence P = S + 2C + 3H using configured weights.
 * Prominence reflects engagement only and never alters credibility or resolution.
 */
function computeProminence(engagement = {}) {
  const s = Number(engagement.supportCount || 0);
  const c = Number(engagement.commentCount || 0);
  const h = Number(engagement.shareCount || 0);
  const { support, comment, share } = rankingConfig.weights;
  return support * s + comment * c + share * h;
}

/**
 * Computes time-decayed ranking score R = P / (1 + a)^b
 * where a = report age in hours and b = RANKING_DECAY_EXPONENT (default 1.5).
 */
function computeRankingScore(
  report,
  now = new Date(),
  decayExponent = rankingConfig.decayExponent
) {
  const prominence = computeProminence(report.engagement);
  const createdMs = new Date(report.createdAt).getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const ageHours = Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60));
  const ranking = prominence / Math.pow(1 + ageHours, decayExponent);
  return {
    prominence,
    ageHours,
    ranking,
  };
}

/**
 * Sorts an array of report objects in descending order of ranking score R,
 * breaking ties by newest createdAt then _id.
 */
function rankReports(reports, now = new Date(), decayExponent = rankingConfig.decayExponent) {
  const scored = reports.map((report) => {
    const metrics = computeRankingScore(report, now, decayExponent);
    return { report, metrics };
  });

  scored.sort((a, b) => {
    if (b.metrics.ranking !== a.metrics.ranking) {
      return b.metrics.ranking - a.metrics.ranking;
    }
    const timeDiff =
      new Date(b.report.createdAt).getTime() - new Date(a.report.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return String(b.report._id || b.report.id).localeCompare(
      String(a.report._id || a.report.id)
    );
  });

  return scored.map(({ report, metrics }) => ({
    ...report,
    _rankingMetrics: metrics,
  }));
}

module.exports = {
  computeProminence,
  computeRankingScore,
  rankReports,
};
