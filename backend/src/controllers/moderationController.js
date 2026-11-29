const moderationService = require('../services/moderationService');

async function getQueue(_req, res, next) {
  try {
    const queue = await moderationService.getModerationQueue();
    return res.status(200).json({ data: queue });
  } catch (err) {
    return next(err);
  }
}

async function decide(req, res, next) {
  try {
    const result = await moderationService.decideModeration(
      req.validated.params.id,
      req.user,
      req.validated.body,
      req.ip
    );
    return res.status(200).json({ data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getQueue,
  decide,
};
