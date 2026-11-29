const mongoose = require('mongoose');

const REPORT_CATEGORIES = ['ROADS', 'WATER', 'ELECTRICITY', 'SANITATION', 'OTHER'];
const REPORT_STATUSES = [
  'REPORTED',
  'VALIDATED',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'PENDING_CONFIRMATION',
  'VERIFIED_RESOLVED',
  'DISPUTED',
  'REOPENED',
  'UNDER_REVIEW',
];
const CREDIBILITY_STATES = ['UNREVIEWED', 'SUPPORTED', 'DISPUTED'];
const RESOLUTION_MODES = ['NONE', 'COMMUNITY_VERIFIED', 'SINGLE_CONFIRMED'];

const reportSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 120,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 2000,
    },
    category: {
      type: String,
      required: true,
      enum: REPORT_CATEGORIES,
    },
    // Placeholder until authentication is implemented in Phase 3 (null-allowed).
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    areaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Area',
      required: true,
    },
    // Trust rule: status, credibility, resolution, and engagement are server-owned only.
    status: {
      type: String,
      enum: REPORT_STATUSES,
      default: 'REPORTED',
    },
    credibility: {
      score: {
        type: Number,
        default: 0,
        min: 0,
        max: 1,
      },
      state: {
        type: String,
        enum: CREDIBILITY_STATES,
        default: 'UNREVIEWED',
      },
    },
    resolution: {
      confidence: {
        type: Number,
        default: 0,
        min: 0,
        max: 1,
      },
      mode: {
        type: String,
        enum: RESOLUTION_MODES,
        default: 'NONE',
      },
      attemptNumber: {
        type: Number,
        default: 0,
        min: 0,
      },
      proposedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      proposedAt: {
        type: Date,
        default: null,
      },
      verifiedBy: {
        type: [
          {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
          },
        ],
        default: [],
      },
      previousAttempts: {
        type: [
          {
            attemptNumber: Number,
            mode: String,
            confidence: Number,
            proposedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
            proposedAt: Date,
            verifiedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
            closedAt: Date,
            reopenedAt: Date,
            reopenReason: String,
          },
        ],
        default: [],
      },
    },
    engagement: {
      supportCount: {
        type: Number,
        default: 0,
        min: 0,
      },
      commentCount: {
        type: Number,
        default: 0,
        min: 0,
      },
      shareCount: {
        type: Number,
        default: 0,
        min: 0,
      },
    },
    antiBrigading: {
      burstFlagged: {
        type: Boolean,
        default: false,
      },
      burstFlaggedAt: {
        type: Date,
        default: null,
      },
      burstCount: {
        type: Number,
        default: 0,
      },
    },
    // Stored as optional GeoJSON Point; public serializers must never expose exact coordinates.
    location: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
      },
    },
    mergedInto: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      default: null,
    },
    isHidden: {
      type: Boolean,
      default: false,
    },
    removedReason: {
      type: String,
      default: null,
    },
    endorsements: {
      type: [
        {
          organizationName: String,
          organizationType: String,
          note: String,
          createdAt: Date,
        },
      ],
      default: [],
    },
    escalationsSent: {
      type: [String],
      enum: ['UNACK_72H', 'UNRESOLVED_7D', 'UNRESOLVED_15D'],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

reportSchema.index({ areaId: 1, createdAt: -1 });
reportSchema.index({ areaId: 1, status: 1 });
reportSchema.index({ location: '2dsphere' }, { sparse: true });

const Report = mongoose.model('Report', reportSchema);

module.exports = {
  Report,
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  CREDIBILITY_STATES,
  RESOLUTION_MODES,
};
