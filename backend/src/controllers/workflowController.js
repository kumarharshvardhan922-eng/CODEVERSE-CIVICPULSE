const workflowService = require('../services/workflowService');
const { serializeReport } = require('../utils/serializers');

async function acknowledge(req, res, next) {
  try {
    const report = await workflowService.acknowledgeReport(
      req.validated.params.id,
      req.user,
      req.validated.body.reason,
      req.ip
    );
    return res.status(200).json({ data: serializeReport(report) });
  } catch (err) {
    return next(err);
  }
}

async function officialUpdate(req, res, next) {
  try {
    const report = await workflowService.postOfficialUpdate(
      req.validated.params.id,
      req.user,
      req.validated.body,
      req.ip
    );
    return res.status(200).json({ data: serializeReport(report) });
  } catch (err) {
    return next(err);
  }
}

async function proposeResolve(req, res, next) {
  try {
    const report = await workflowService.proposeResolution(
      req.validated.params.id,
      req.user,
      req.validated.body.completionNote,
      req.ip
    );
    return res.status(200).json({ data: serializeReport(report) });
  } catch (err) {
    return next(err);
  }
}

async function verifyResolution(req, res, next) {
  try {
    const result = await workflowService.verifyResolution(
      req.validated.params.id,
      req.user,
      req.validated.body.note,
      req.ip
    );
    return res.status(200).json({
      data: serializeReport(result.report),
      meta: {
        newlyCreated: result.newlyCreated,
        autoResolved: result.autoResolved,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function dispute(req, res, next) {
  try {
    const report = await workflowService.disputeResolution(
      req.validated.params.id,
      req.user,
      req.validated.body.reason,
      req.ip
    );
    return res.status(200).json({ data: serializeReport(report) });
  } catch (err) {
    return next(err);
  }
}

async function reopen(req, res, next) {
  try {
    const report = await workflowService.reopenReport(
      req.validated.params.id,
      req.user,
      req.validated.body.reason,
      req.ip
    );
    return res.status(200).json({ data: serializeReport(report) });
  } catch (err) {
    return next(err);
  }
}

async function history(req, res, next) {
  try {
    const timeline = await workflowService.getReportHistory(
      req.validated.params.id
    );
    return res.status(200).json({ data: timeline });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  acknowledge,
  officialUpdate,
  proposeResolve,
  verifyResolution,
  dispute,
  reopen,
  history,
};
