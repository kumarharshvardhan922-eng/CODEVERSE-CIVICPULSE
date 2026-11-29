const express = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const { requireRole, requireAuthorityLevel } = require('../middleware/authorize');
const adminController = require('../controllers/adminController');
const {
  roleRequestIdParamSchema,
  listRoleRequestsQuerySchema,
  approveRoleRequestSchema,
  rejectRoleRequestSchema,
} = require('../validators/authValidators');
const {
  adminUserIdParamSchema,
  adminListUsersQuerySchema,
  adminUpdateUserSchema,
} = require('../validators/dashboardValidators');

const router = express.Router();

router.use(authenticate, requireRole('authority'), requireAuthorityLevel('admin'));

router.get(
  '/role-requests',
  validate({ query: listRoleRequestsQuerySchema }),
  adminController.listRoleRequests
);

router.post(
  '/role-requests/:id/approve',
  csrfProtect,
  validate({ params: roleRequestIdParamSchema, body: approveRoleRequestSchema }),
  adminController.approveRoleRequest
);

router.post(
  '/role-requests/:id/reject',
  csrfProtect,
  validate({ params: roleRequestIdParamSchema, body: rejectRoleRequestSchema }),
  adminController.rejectRoleRequest
);

router.get(
  '/users',
  validate({ query: adminListUsersQuerySchema }),
  adminController.listUsers
);

router.patch(
  '/users/:id',
  csrfProtect,
  validate({ params: adminUserIdParamSchema, body: adminUpdateUserSchema }),
  adminController.updateUser
);

module.exports = router;
