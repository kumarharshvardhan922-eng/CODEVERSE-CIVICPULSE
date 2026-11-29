const express = require('express');
const validate = require('../middleware/validate');
const dashboardController = require('../controllers/dashboardController');
const { scorecardQuerySchema } = require('../validators/dashboardValidators');

const router = express.Router();

router.get(
  '/',
  validate({ query: scorecardQuerySchema }),
  dashboardController.publicScorecard
);

module.exports = router;
