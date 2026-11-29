const express = require('express');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const {
  requireRole,
  requireAuthorityLevel,
  requireScope,
} = require('../middleware/authorize');
const { getEnv } = require('../config/environment');
const { Report } = require('../models/Report');
const { notFoundError } = require('../utils/errors');
const rankingConfig = require('../config/rankingConfig');
const reportController = require('../controllers/reportController');
const engagementController = require('../controllers/engagementController');
const workflowController = require('../controllers/workflowController');
const credibilityController = require('../controllers/credibilityController');
const evidenceController = require('../controllers/evidenceController');
const {
  createReportSchema,
  listReportsQuerySchema,
  reportIdParamSchema,
} = require('../validators/reportValidators');
const {
  createCommentSchema,
  listCommentsQuerySchema,
} = require('../validators/engagementValidators');
const {
  acknowledgeSchema,
  officialUpdateSchema,
  resolveProposalSchema,
  verifyResolutionSchema,
  reasonSchema,
} = require('../validators/workflowValidators');
const {
  validateReportSchema,
  mergeReportSchema,
  flagReportSchema,
  endorseReportSchema,
} = require('../validators/credibilityValidators');
const { evidenceUploadBodySchema } = require('../validators/evidenceValidators');

function uploadEvidenceMiddleware(req, res, next) {
  const config = getEnv();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.MAX_UPLOAD_MB * 1024 * 1024,
      files: 1,
    },
  }).single('file');
  return upload(req, res, next);
}

async function loadReportScope(req) {
  const rep = await Report.findById(req.params.id).lean();
  if (!rep) {
    throw notFoundError('Report not found');
  }
  return { areaId: rep.areaId, department: rep.category };
}

const router = express.Router();

const commentRateLimiter = rateLimit({
  windowMs: rankingConfig.antiBrigading.commentRateWindowMs,
  max: rankingConfig.antiBrigading.commentRateMaxPerUser,
  keyGenerator: (req) => (req.user && req.user.id) || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Comment rate limit exceeded, please slow down',
    },
  },
});

const shareRateLimiter = rateLimit({
  windowMs: rankingConfig.antiBrigading.shareRateWindowMs,
  max: rankingConfig.antiBrigading.shareRateMaxPerUser,
  keyGenerator: (req) => (req.user && req.user.id) || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Share rate limit exceeded, please slow down',
    },
  },
});

router.get(
  '/',
  validate({ query: listReportsQuerySchema }),
  reportController.listReports
);

router.get(
  '/:id',
  validate({ params: reportIdParamSchema }),
  reportController.getReport
);

router.post(
  '/',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  validate({ body: createReportSchema }),
  reportController.createReport
);

router.post(
  '/:id/support',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  validate({ params: reportIdParamSchema }),
  engagementController.supportReport
);

router.delete(
  '/:id/support',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  validate({ params: reportIdParamSchema }),
  engagementController.unsupportReport
);

router.post(
  '/:id/comments',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  commentRateLimiter,
  validate({ params: reportIdParamSchema, body: createCommentSchema }),
  engagementController.createComment
);

router.get(
  '/:id/comments',
  validate({ params: reportIdParamSchema, query: listCommentsQuerySchema }),
  engagementController.getComments
);

router.post(
  '/:id/share',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  shareRateLimiter,
  validate({ params: reportIdParamSchema }),
  engagementController.shareReport
);

router.post(
  '/:id/acknowledge',
  authenticate,
  csrfProtect,
  requireRole('authority'),
  requireAuthorityLevel('ward_officer', 'department_head', 'commissioner'),
  validate({ params: reportIdParamSchema, body: acknowledgeSchema }),
  requireScope(loadReportScope),
  workflowController.acknowledge
);

router.post(
  '/:id/official-update',
  authenticate,
  csrfProtect,
  requireRole('authority'),
  requireAuthorityLevel(
    'ward_officer',
    'department_head',
    'commissioner',
    'moderator'
  ),
  validate({ params: reportIdParamSchema, body: officialUpdateSchema }),
  requireScope(loadReportScope),
  workflowController.officialUpdate
);

router.post(
  '/:id/resolve',
  authenticate,
  csrfProtect,
  requireRole('authority'),
  requireAuthorityLevel('ward_officer', 'department_head', 'commissioner'),
  validate({ params: reportIdParamSchema, body: resolveProposalSchema }),
  requireScope(loadReportScope),
  workflowController.proposeResolve
);

router.post(
  '/:id/verify-resolution',
  authenticate,
  csrfProtect,
  requireRole('user'),
  validate({ params: reportIdParamSchema, body: verifyResolutionSchema }),
  workflowController.verifyResolution
);

router.post(
  '/:id/dispute',
  authenticate,
  csrfProtect,
  requireRole('user'),
  validate({ params: reportIdParamSchema, body: reasonSchema }),
  workflowController.dispute
);

router.post(
  '/:id/reopen',
  authenticate,
  csrfProtect,
  requireRole('user', 'authority'),
  validate({ params: reportIdParamSchema, body: reasonSchema }),
  workflowController.reopen
);

router.get(
  '/:id/history',
  validate({ params: reportIdParamSchema }),
  workflowController.history
);

router.post(
  '/:id/validate',
  authenticate,
  csrfProtect,
  requireRole('user'),
  validate({ params: reportIdParamSchema, body: validateReportSchema }),
  credibilityController.validateReport
);

router.get(
  '/:id/duplicates',
  validate({ params: reportIdParamSchema }),
  credibilityController.getDuplicates
);

router.post(
  '/:id/merge',
  authenticate,
  csrfProtect,
  requireRole('authority'),
  requireAuthorityLevel('moderator'),
  validate({ params: reportIdParamSchema, body: mergeReportSchema }),
  credibilityController.mergeReport
);

router.post(
  '/:id/flag',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  validate({ params: reportIdParamSchema, body: flagReportSchema }),
  credibilityController.flagReport
);

router.post(
  '/:id/endorse',
  authenticate,
  csrfProtect,
  requireRole('stakeholder'),
  validate({ params: reportIdParamSchema, body: endorseReportSchema }),
  credibilityController.endorseReport
);

router.get(
  '/:id/evidence',
  validate({ params: reportIdParamSchema }),
  evidenceController.listReportEvidence
);

router.post(
  '/:id/evidence',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  uploadEvidenceMiddleware,
  validate({ params: reportIdParamSchema, body: evidenceUploadBodySchema }),
  evidenceController.uploadReportEvidence
);

module.exports = router;
