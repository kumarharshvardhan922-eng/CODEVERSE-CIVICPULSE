const areaService = require('../services/areaService');

async function getAreas(_req, res, next) {
  try {
    const areas = await areaService.listAreas();
    return res.status(200).json({ data: areas });
  } catch (err) {
    return next(err);
  }
}

async function followArea(req, res, next) {
  try {
    const result = await areaService.followArea(
      req.validated.params.id,
      req.user.id
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

async function unfollowArea(req, res, next) {
  try {
    const result = await areaService.unfollowArea(
      req.validated.params.id,
      req.user.id
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAreas,
  followArea,
  unfollowArea,
};
