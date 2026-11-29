const express = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const { requireRole, requireAuthorityLevel } = require('../middleware/authorize');
const { Report } = require('../models/Report');
const escalationService = require('../services/escalationService');
const { notFoundError } = require('../utils/errors');
const { simulateEscalationSchema } = require('../validators/dashboardValidators');

const router = express.Router();

// Strictly disabled in production.
router.use((_req, res, next) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Development endpoints are disabled in production' },
    });
  }
  return next();
});

router.post(
  '/simulate-escalation',
  authenticate,
  csrfProtect,
  requireRole('authority'),
  requireAuthorityLevel('admin', 'ward_officer', 'department_head', 'commissioner', 'moderator'),
  validate({ body: simulateEscalationSchema }),
  async (req, res, next) => {
    try {
      const { reportId, advanceHours } = req.validated.body;
      if (reportId && advanceHours > 0) {
        const rep = await Report.findById(reportId);
        if (!rep) throw notFoundError('Report not found');
        const shifted = new Date(
          new Date(rep.createdAt).getTime() - advanceHours * 60 * 60 * 1000
        );
        // Update createdAt directly in dev simulation so live age-based SLA triggers immediately
        await Report.collection.updateOne(
          { _id: rep._id },
          { $set: { createdAt: shifted } }
        );
      }
      const triggered = await escalationService.evaluateEscalations(new Date());
      return res.status(200).json({ data: { triggered } });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
