const express = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const { requireRole } = require('../middleware/authorize');
const areaController = require('../controllers/areaController');
const { areaIdParamSchema } = require('../validators/dashboardValidators');

const router = express.Router();

router.get('/', areaController.getAreas);

router.post(
  '/:id/follow',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  validate({ params: areaIdParamSchema }),
  areaController.followArea
);

router.delete(
  '/:id/follow',
  authenticate,
  csrfProtect,
  requireRole('user', 'stakeholder', 'authority'),
  validate({ params: areaIdParamSchema }),
  areaController.unfollowArea
);

module.exports = router;
