const mongoose = require('mongoose');

const EVIDENCE_TYPES = ['BEFORE', 'AFTER', 'OTHER'];

const evidenceSchema = new mongoose.Schema(
  {
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Private original key (never exposed in public responses)
    storageKey: {
      type: String,
      required: true,
    },
    // Sanitised EXIF-stripped public copy key
    publicKey: {
      type: String,
      required: true,
    },
    contentType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true,
    },
    fileSize: {
      type: Number,
      required: true,
      min: 1,
    },
    sha256: {
      type: String,
      required: true,
    },
    perceptualHash: {
      type: String,
      required: true,
    },
    evidenceType: {
      type: String,
      enum: EVIDENCE_TYPES,
      required: true,
    },
    checks: {
      validType: { type: Boolean, default: false },
      sizeOk: { type: Boolean, default: false },
      metadataStripped: { type: Boolean, default: false },
      duplicateOfEvidenceId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Evidence',
        default: null,
      },
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

evidenceSchema.index({ reportId: 1, createdAt: 1 });
evidenceSchema.index({ sha256: 1 });

const Evidence = mongoose.model('Evidence', evidenceSchema);

module.exports = {
  Evidence,
  EVIDENCE_TYPES,
};
