const express = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const evidenceController = require('../controllers/evidenceController');
const { evidenceIdParamSchema } = require('../validators/evidenceValidators');

const router = express.Router();

router.get('/public/:filename', evidenceController.servePublicEvidence);

router.get(
  '/:id/original',
  authenticate,
  validate({ params: evidenceIdParamSchema }),
  evidenceController.serveOriginalEvidence
);

router.delete(
  '/:id',
  authenticate,
  csrfProtect,
  validate({ params: evidenceIdParamSchema }),
  evidenceController.deleteEvidence
);

module.exports = router;
