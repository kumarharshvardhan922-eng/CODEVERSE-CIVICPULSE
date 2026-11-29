const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/authorize');
const dashboardController = require('../controllers/dashboardController');

const router = express.Router();

router.get(
  '/queue',
  authenticate,
  requireRole('authority'),
  dashboardController.authorityQueue
);

module.exports = router;
