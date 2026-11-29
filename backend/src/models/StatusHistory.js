const mongoose = require('mongoose');
const { REPORT_STATUSES } = require('./Report');

const ACTOR_ROLES = [
  'system',
  'user',
  'stakeholder',
  'ward_officer',
  'department_head',
  'commissioner',
  'moderator',
  'admin',
];

const statusHistorySchema = new mongoose.Schema(
  {
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
    },
    oldStatus: {
      type: String,
      enum: [...REPORT_STATUSES, null],
      default: null,
    },
    newStatus: {
      type: String,
      enum: REPORT_STATUSES,
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorRole: {
      type: String,
      enum: ACTOR_ROLES,
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

statusHistorySchema.index({ reportId: 1, createdAt: 1 });
statusHistorySchema.index({ newStatus: 1, createdAt: 1 });

// Append-only enforcement: StatusHistory records may never be modified or deleted.
const blockMutation = function blockHistoryMutation() {
  throw new Error('StatusHistory is append-only and cannot be modified or deleted');
};

statusHistorySchema.pre('updateOne', blockMutation);
statusHistorySchema.pre('updateMany', blockMutation);
statusHistorySchema.pre('findOneAndUpdate', blockMutation);
statusHistorySchema.pre('deleteOne', blockMutation);
statusHistorySchema.pre('deleteMany', blockMutation);
statusHistorySchema.pre('findOneAndDelete', blockMutation);

const StatusHistory = mongoose.model('StatusHistory', statusHistorySchema);

module.exports = {
  StatusHistory,
  ACTOR_ROLES,
};
