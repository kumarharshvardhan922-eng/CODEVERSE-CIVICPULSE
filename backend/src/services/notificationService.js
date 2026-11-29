const { Notification } = require('../models/Notification');
const { User } = require('../models/User');
const { notFoundError } = require('../utils/errors');

async function createNotification({ userId, type, title, message, reportId = null }) {
  if (!userId) return null;
  return Notification.create({
    userId,
    type,
    title,
    message,
    reportId,
  });
}

async function notifyAreaFollowers({
  areaId,
  excludeUserIds = [],
  type,
  title,
  message,
  reportId = null,
}) {
  if (!areaId) return [];
  const followers = await User.find({
    followedAreas: areaId,
    approvalStatus: 'approved',
    _id: { $nin: excludeUserIds },
  })
    .select('_id')
    .lean();

  if (followers.length === 0) return [];
  return Notification.insertMany(
    followers.map((u) => ({
      userId: u._id,
      type,
      title,
      message,
      reportId,
    }))
  );
}

async function listNotifications(userId, { unreadOnly = false, page = 1, limit = 20 }) {
  const filter = { userId };
  if (unreadOnly) {
    filter.isRead = false;
  }

  const [total, unreadCount, docs] = await Promise.all([
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, isRead: false }),
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    items: docs.map((n) => ({
      id: String(n._id),
      type: n.type,
      title: n.title,
      message: n.message,
      reportId: n.reportId ? String(n.reportId) : null,
      isRead: Boolean(n.isRead),
      readAt: n.readAt || null,
      createdAt: n.createdAt,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
    },
    unreadCount,
  };
}

async function markNotificationRead(notificationId, userId) {
  const doc = await Notification.findOne({ _id: notificationId, userId });
  if (!doc) {
    throw notFoundError('Notification not found');
  }
  if (!doc.isRead) {
    doc.isRead = true;
    doc.readAt = new Date();
    await doc.save();
  }
  return {
    id: String(doc._id),
    isRead: doc.isRead,
    readAt: doc.readAt,
  };
}

module.exports = {
  createNotification,
  notifyAreaFollowers,
  listNotifications,
  markNotificationRead,
};
