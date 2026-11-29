const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { setEnv } = require('./config/environment');
const logger = require('./utils/logger');
const healthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const moderationRoutes = require('./routes/moderationRoutes');
const areaRoutes = require('./routes/areaRoutes');
const reportRoutes = require('./routes/reportRoutes');
const evidenceRoutes = require('./routes/evidenceRoutes');
const authorityRoutes = require('./routes/authorityRoutes');
const scorecardRoutes = require('./routes/scorecardRoutes');
const stakeholderRoutes = require('./routes/stakeholderRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const devRoutes = require('./routes/devRoutes');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

function createApp(config) {
  setEnv(config);
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());

  // Standing rule 1: allow only the configured FRONTEND_URL with credentials enabled.
  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser / same-host CLI tools (no Origin header) or configured frontend.
        if (!origin || origin === config.FRONTEND_URL) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again later',
      },
    },
  });

  app.use('/api/v1', apiLimiter);

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info(
        {
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
        },
        'HTTP request'
      );
    });
    next();
  });

  app.use('/api/v1', healthRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/moderation', moderationRoutes);
  app.use('/api/v1/areas', areaRoutes);
  app.use('/api/v1/reports', reportRoutes);
  app.use('/api/v1/evidence', evidenceRoutes);
  app.use('/api/v1/authority', authorityRoutes);
  app.use('/api/v1/scorecard', scorecardRoutes);
  app.use('/api/v1/stakeholder', stakeholderRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/dev', devRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
