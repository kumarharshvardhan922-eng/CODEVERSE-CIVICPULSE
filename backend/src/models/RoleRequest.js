const mongoose = require('mongoose');
const { AUTHORITY_LEVELS } = require('./User');

const REQUESTABLE_ROLES = ['stakeholder', 'authority'];
const ROLE_REQUEST_STATUSES = ['pending', 'approved', 'rejected'];

const roleRequestSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    requestedRole: {
      type: String,
      enum: REQUESTABLE_ROLES,
      required: true,
    },
    authorityLevel: {
      type: String,
      enum: [...AUTHORITY_LEVELS, null],
      default: null,
    },
    organization: {
      name: { type: String, trim: true, default: null },
      type: { type: String, trim: true, default: null },
    },
    requestedScope: {
      areaIds: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Area' }],
        default: [],
      },
      departments: {
        type: [String],
        default: [],
      },
    },
    evidenceNote: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    status: {
      type: String,
      enum: ROLE_REQUEST_STATUSES,
      default: 'pending',
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

roleRequestSchema.index({ status: 1, createdAt: -1 });

const RoleRequest = mongoose.model('RoleRequest', roleRequestSchema);

module.exports = {
  RoleRequest,
  REQUESTABLE_ROLES,
  ROLE_REQUEST_STATUSES,
};
