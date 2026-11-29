const engagementService = require('../services/engagementService');

async function supportReport(req, res, next) {
  try {
    const result = await engagementService.addSupport(
      req.validated.params.id,
      req.user.id
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function unsupportReport(req, res, next) {
  try {
    const result = await engagementService.removeSupport(
      req.validated.params.id,
      req.user.id
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function createComment(req, res, next) {
  try {
    const result = await engagementService.addComment(
      req.validated.params.id,
      req.user.id,
      req.validated.body.body
    );
    return res.status(201).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function getComments(req, res, next) {
  try {
    const result = await engagementService.listComments(
      req.validated.params.id,
      req.validated.query
    );
    return res.status(200).json({
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    return next(err);
  }
}

async function shareReport(req, res, next) {
  try {
    const result = await engagementService.addShare(
      req.validated.params.id,
      req.user.id
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  supportReport,
  unsupportReport,
  createComment,
  getComments,
  shareReport,
};
