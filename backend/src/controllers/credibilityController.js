const credibilityService = require('../services/credibilityService');
const moderationService = require('../services/moderationService');

async function validateReport(req, res, next) {
  try {
    const result = await credibilityService.submitValidation(
      req.validated.params.id,
      req.user,
      req.validated.body.kind,
      req.ip
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function getDuplicates(req, res, next) {
  try {
    const suggestions = await moderationService.suggestDuplicatesForReport(
      req.validated.params.id
    );
    return res.status(200).json({ data: suggestions });
  } catch (err) {
    return next(err);
  }
}

async function mergeReport(req, res, next) {
  try {
    const result = await moderationService.mergeDuplicateReport(
      req.validated.params.id,
      req.validated.body.duplicateReportId,
      req.user,
      req.validated.body.reason,
      req.ip
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function flagReport(req, res, next) {
  try {
    const result = await moderationService.flagReport(
      req.validated.params.id,
      req.user,
      req.validated.body,
      req.ip
    );
    return res.status(201).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function endorseReport(req, res, next) {
  try {
    const result = await moderationService.endorseReport(
      req.validated.params.id,
      req.user,
      req.validated.body.note,
      req.ip
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  validateReport,
  getDuplicates,
  mergeReport,
  flagReport,
  endorseReport,
};
