const evidenceService = require('../services/evidenceService');

async function uploadReportEvidence(req, res, next) {
  try {
    const result = await evidenceService.uploadEvidence({
      reportId: req.validated.params.id,
      user: req.user,
      file: req.file,
      evidenceType: req.validated.body.evidenceType,
      ip: req.ip,
    });
    return res.status(201).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function listReportEvidence(req, res, next) {
  try {
    const items = await evidenceService.listReportEvidence(req.validated.params.id);
    return res.status(200).json({ data: items });
  } catch (err) {
    return next(err);
  }
}

async function servePublicEvidence(req, res, next) {
  try {
    const { stream, contentType } = await evidenceService.getPublicEvidenceFile(
      req.params.filename
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    stream.on('error', next);
    return stream.pipe(res);
  } catch (err) {
    return next(err);
  }
}

async function serveOriginalEvidence(req, res, next) {
  try {
    const { stream, contentType } = await evidenceService.getOriginalEvidenceFile(
      req.validated.params.id,
      req.user
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    stream.on('error', next);
    return stream.pipe(res);
  } catch (err) {
    return next(err);
  }
}

async function deleteEvidence(req, res, next) {
  try {
    const result = await evidenceService.softDeleteEvidence(
      req.validated.params.id,
      req.user,
      req.ip
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  uploadReportEvidence,
  listReportEvidence,
  servePublicEvidence,
  serveOriginalEvidence,
  deleteEvidence,
};
