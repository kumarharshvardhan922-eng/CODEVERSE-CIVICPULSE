const { unauthorizedError, forbiddenError } = require('../utils/errors');

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorizedError('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        forbiddenError('Your role is not permitted to perform this action')
      );
    }
    return next();
  };
}

function requireAuthorityLevel(...allowedLevels) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorizedError('Authentication required'));
    }
    if (
      req.user.role !== 'authority' ||
      !allowedLevels.includes(req.user.authorityLevel)
    ) {
      return next(
        forbiddenError('Required authority level not met for this action')
      );
    }
    return next();
  };
}

/**
 * Checks whether an authority user has scope over the target areaId and optional department.
 * ward_officer, department_head, and commissioner must have explicit areaId scope.
 */
function hasScope(user, { areaId, department } = {}) {
  if (!user || user.role !== 'authority') return false;
  if (user.authorityLevel === 'admin' || user.authorityLevel === 'moderator') {
    return true;
  }

  const scopedAreas = Array.isArray(user.scope?.areaIds)
    ? user.scope.areaIds.map(String)
    : [];

  if (areaId && !scopedAreas.includes(String(areaId))) {
    return false;
  }

  const scopedDepts = Array.isArray(user.scope?.departments)
    ? user.scope.departments
    : [];
  if (department && scopedDepts.length > 0 && !scopedDepts.includes(department)) {
    return false;
  }

  return true;
}

function requireScope(resolveContext) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(unauthorizedError('Authentication required'));
      }
      if (req.user.role !== 'authority') {
        return next(forbiddenError('Authority role required'));
      }

      const context = await resolveContext(req);
      if (!hasScope(req.user, context)) {
        return next(
          forbiddenError('Target resource is outside your assigned ward or department scope')
        );
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  requireRole,
  requireAuthorityLevel,
  requireScope,
  hasScope,
};
