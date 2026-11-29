const mongoose = require('mongoose');

const VALIDATION_KINDS = ['CONFIRMS_ISSUE', 'DISPUTES_ISSUE'];

const validationSchema = new mongoose.Schema(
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
    kind: {
      type: String,
      enum: VALIDATION_KINDS,
      required: true,
    },
    ipHash: {
      type: String,
      default: null,
    },
    integrityFlags: {
      rateFlagged: { type: Boolean, default: false },
      burstFlagged: { type: Boolean, default: false },
      sameIpClusterFlagged: { type: Boolean, default: false },
      newAccountFlagged: { type: Boolean, default: false },
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

validationSchema.index({ reportId: 1, userId: 1 }, { unique: true });
validationSchema.index({ reportId: 1, createdAt: -1 });

const Validation = mongoose.model('Validation', validationSchema);

module.exports = {
  Validation,
  VALIDATION_KINDS,
};
