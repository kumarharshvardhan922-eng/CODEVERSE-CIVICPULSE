const express = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const notificationController = require('../controllers/notificationController');
const {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} = require('../validators/dashboardValidators');

const router = express.Router();

router.use(authenticate);

router.get(
  '/',
  validate({ query: listNotificationsQuerySchema }),
  notificationController.listNotifications
);

router.post(
  '/:id/read',
  csrfProtect,
  validate({ params: notificationIdParamSchema }),
  notificationController.markRead
);

module.exports = router;
