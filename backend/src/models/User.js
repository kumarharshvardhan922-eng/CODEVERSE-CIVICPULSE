const mongoose = require('mongoose');

const USER_ROLES = ['user', 'stakeholder', 'authority'];
const AUTHORITY_LEVELS = [
  'ward_officer',
  'department_head',
  'commissioner',
  'moderator',
  'admin',
];
const APPROVAL_STATUSES = ['approved', 'pending', 'rejected', 'suspended'];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      default: null,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    // Trust rule: role, authorityLevel, scope, and approvalStatus are assigned only by the server.
    role: {
      type: String,
      enum: USER_ROLES,
      default: 'user',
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
    scope: {
      areaIds: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Area' }],
        default: [],
      },
      departments: {
        type: [String],
        default: [],
      },
    },
    areaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Area',
      default: null,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    approvalStatus: {
      type: String,
      enum: APPROVAL_STATUSES,
      default: 'approved',
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    followedAreas: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Area' }],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

userSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

const User = mongoose.model('User', userSchema);

module.exports = {
  User,
  USER_ROLES,
  AUTHORITY_LEVELS,
  APPROVAL_STATUSES,
};
