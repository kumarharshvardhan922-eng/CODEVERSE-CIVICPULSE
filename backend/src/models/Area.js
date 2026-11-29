const mongoose = require('mongoose');

const areaSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    wardNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    boundary: {
      type: {
        type: String,
        enum: ['Polygon'],
      },
      coordinates: {
        type: [[[Number]]],
      },
    },
  },
  {
    timestamps: true,
  }
);

areaSchema.index({ city: 1, wardNumber: 1 }, { unique: true });

module.exports = mongoose.model('Area', areaSchema);
