const express = require('express');
const rateLimit = require('express-rate-limit');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { csrfProtect } = require('../middleware/csrf');
const authController = require('../controllers/authController');
const {
  signupSchema,
  loginSchema,
  roleRequestSchema,
} = require('../validators/authValidators');

const router = express.Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 30),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many authentication attempts, please try again later',
    },
  },
});

const roleRequestRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => (req.user && req.user.id) || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many role requests, please try again later',
    },
  },
});

router.post(
  '/signup',
  authRateLimiter,
  validate({ body: signupSchema }),
  authController.signup
);

router.post(
  '/login',
  authRateLimiter,
  validate({ body: loginSchema }),
  authController.login
);

router.post('/logout', csrfProtect, authController.logout);

router.get('/me', authenticate, authController.me);

router.post(
  '/request-role',
  authenticate,
  csrfProtect,
  roleRequestRateLimiter,
  validate({ body: roleRequestSchema }),
  authController.requestRole
);

module.exports = router;
