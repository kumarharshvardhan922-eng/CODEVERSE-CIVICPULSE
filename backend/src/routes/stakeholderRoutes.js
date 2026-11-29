const express = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/authorize');
const dashboardController = require('../controllers/dashboardController');
const {
  stakeholderAnalyticsQuerySchema,
} = require('../validators/dashboardValidators');

const router = express.Router();

router.get(
  '/analytics',
  authenticate,
  requireRole('stakeholder'),
  validate({ query: stakeholderAnalyticsQuerySchema }),
  dashboardController.stakeholderAnalytics
);

module.exports = router;
