const dashboardService = require('../services/dashboardService');

async function authorityQueue(req, res, next) {
  try {
    const items = await dashboardService.getAuthorityQueue(req.user);
    return res.status(200).json({ data: items });
  } catch (err) {
    return next(err);
  }
}

async function publicScorecard(req, res, next) {
  try {
    const scorecard = await dashboardService.getPublicScorecard(
      req.validated.query.areaId
    );
    return res.status(200).json({ data: scorecard });
  } catch (err) {
    return next(err);
  }
}

async function stakeholderAnalytics(req, res, next) {
  try {
    const { areaId, format } = req.validated.query;
    const result = await dashboardService.getStakeholderAnalytics(req.user, {
      areaId,
      format,
    });
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="civicpulse-stakeholder-analytics.csv"'
      );
      return res.status(200).send(result.csv);
    }
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  authorityQueue,
  publicScorecard,
  stakeholderAnalytics,
};
