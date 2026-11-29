const mongoose = require('mongoose');

const RESOLUTION_VOTE_TYPES = ['CONFIRM', 'DISPUTE'];

const resolutionVoteSchema = new mongoose.Schema(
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
    attemptNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    vote: {
      type: String,
      enum: RESOLUTION_VOTE_TYPES,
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

// Enforces one vote per eligible user per report per resolution attempt.
resolutionVoteSchema.index(
  { reportId: 1, userId: 1, attemptNumber: 1 },
  { unique: true }
);

const ResolutionVote = mongoose.model('ResolutionVote', resolutionVoteSchema);

module.exports = {
  ResolutionVote,
  RESOLUTION_VOTE_TYPES,
};
