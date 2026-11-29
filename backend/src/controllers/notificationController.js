const notificationService = require('../services/notificationService');

async function listNotifications(req, res, next) {
  try {
    const result = await notificationService.listNotifications(
      req.user.id,
      req.validated.query
    );
    return res.status(200).json({
      data: result.items,
      pagination: result.pagination,
      meta: { unreadCount: result.unreadCount },
    });
  } catch (err) {
    return next(err);
  }
}

async function markRead(req, res, next) {
  try {
    const updated = await notificationService.markNotificationRead(
      req.validated.params.id,
      req.user.id
    );
    return res.status(200).json({ data: updated });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listNotifications,
  markRead,
};
