const express = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const { requireRole, requireAuthorityLevel } = require('../middleware/authorize');
const moderationController = require('../controllers/moderationController');
const { reportIdParamSchema } = require('../validators/reportValidators');
const { moderationDecisionSchema } = require('../validators/credibilityValidators');

const router = express.Router();

router.use(authenticate, requireRole('authority'), requireAuthorityLevel('moderator'));

router.get('/queue', moderationController.getQueue);

router.post(
  '/:id/decision',
  csrfProtect,
  validate({ params: reportIdParamSchema, body: moderationDecisionSchema }),
  moderationController.decide
);

module.exports = router;
