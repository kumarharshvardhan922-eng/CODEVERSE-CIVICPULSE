const mongoose = require('mongoose');

const ENGAGEMENT_TYPES = ['SUPPORT', 'SHARE'];

const engagementSchema = new mongoose.Schema(
  {
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: ENGAGEMENT_TYPES,
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Enforces idempotent one-support and one-share per user per report.
engagementSchema.index({ reportId: 1, userId: 1, type: 1 }, { unique: true });
engagementSchema.index({ reportId: 1, type: 1, createdAt: -1 });

const Engagement = mongoose.model('Engagement', engagementSchema);

module.exports = {
  Engagement,
  ENGAGEMENT_TYPES,
};
