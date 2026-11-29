const reportService = require('../services/reportService');

async function listReports(req, res, next) {
  try {
    const result = await reportService.listReports(req.validated.query);
    return res.status(200).json({
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    return next(err);
  }
}

async function getReport(req, res, next) {
  try {
    const report = await reportService.getReportById(req.validated.params.id);
    return res.status(200).json({ data: report });
  } catch (err) {
    return next(err);
  }
}

async function createReport(req, res, next) {
  try {
    const report = await reportService.createReport(
      req.validated.body,
      req.user.id
    );
    return res.status(201).json({ data: report });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listReports,
  getReport,
  createReport,
};
