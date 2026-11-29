const adminService = require('../services/adminService');

async function listRoleRequests(req, res, next) {
  try {
    const result = await adminService.listRoleRequests(req.validated.query);
    return res.status(200).json({
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    return next(err);
  }
}

async function approveRoleRequest(req, res, next) {
  try {
    const updated = await adminService.approveRoleRequest(
      req.validated.params.id,
      req.user.id,
      req.validated.body,
      req.ip
    );
    return res.status(200).json({ data: updated });
  } catch (err) {
    return next(err);
  }
}

async function rejectRoleRequest(req, res, next) {
  try {
    const updated = await adminService.rejectRoleRequest(
      req.validated.params.id,
      req.user.id,
      req.validated.body,
      req.ip
    );
    return res.status(200).json({ data: updated });
  } catch (err) {
    return next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const result = await adminService.listUsers(req.validated.query);
    return res.status(200).json({
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const updated = await adminService.updateUser(
      req.validated.params.id,
      req.user.id,
      req.validated.body,
      req.ip
    );
    return res.status(200).json({ data: updated });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listRoleRequests,
  approveRoleRequest,
  rejectRoleRequest,
  listUsers,
  updateUser,
};
