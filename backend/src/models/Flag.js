const mongoose = require('mongoose');

const FLAG_REASONS = [
  'SPAM',
  'ABUSE',
  'MISINFORMATION',
  'DUPLICATE',
  'OFF_TOPIC',
  'OTHER',
];
const FLAG_STATUSES = ['open', 'dismissed', 'actioned'];

const flagSchema = new mongoose.Schema(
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
    reason: {
      type: String,
      enum: FLAG_REASONS,
      required: true,
    },
    details: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    status: {
      type: String,
      enum: FLAG_STATUSES,
      default: 'open',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

flagSchema.index({ reportId: 1, userId: 1 }, { unique: true });
flagSchema.index({ status: 1, createdAt: -1 });

const Flag = mongoose.model('Flag', flagSchema);

module.exports = {
  Flag,
  FLAG_REASONS,
  FLAG_STATUSES,
};
