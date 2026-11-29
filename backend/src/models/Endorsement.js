const mongoose = require('mongoose');

const endorsementSchema = new mongoose.Schema(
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
    organizationName: {
      type: String,
      required: true,
      trim: true,
    },
    organizationType: {
      type: String,
      default: 'Organisation',
      trim: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

endorsementSchema.index({ reportId: 1, userId: 1 }, { unique: true });

const Endorsement = mongoose.model('Endorsement', endorsementSchema);

module.exports = Endorsement;
