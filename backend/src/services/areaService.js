const Area = require('../models/Area');
const { User } = require('../models/User');
const { serializeArea } = require('../utils/serializers');
const { notFoundError } = require('../utils/errors');

async function listAreas() {
  const areas = await Area.find().sort({ city: 1, wardNumber: 1 }).lean();
  return areas.map(serializeArea);
}

async function followArea(areaId, userId) {
  const exists = await Area.exists({ _id: areaId });
  if (!exists) throw notFoundError('Area not found');

  const user = await User.findByIdAndUpdate(
    userId,
    { $addToSet: { followedAreas: areaId } },
    { new: true }
  ).lean();

  return {
    areaId: String(areaId),
    followedAreas: (user?.followedAreas || []).map(String),
  };
}

async function unfollowArea(areaId, userId) {
  const exists = await Area.exists({ _id: areaId });
  if (!exists) throw notFoundError('Area not found');

  const user = await User.findByIdAndUpdate(
    userId,
    { $pull: { followedAreas: areaId } },
    { new: true }
  ).lean();

  return {
    areaId: String(areaId),
    followedAreas: (user?.followedAreas || []).map(String),
  };
}

module.exports = {
  listAreas,
  followArea,
  unfollowArea,
};
