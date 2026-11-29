const { env } = require('./config/environment');
const { connectDatabase, disconnectDatabase } = require('./config/database');
const { createApp } = require('./app');
const {
  startEscalationScheduler,
  stopEscalationScheduler,
} = require('./services/escalationService');
const logger = require('./utils/logger');

let server;
let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info({ signal }, 'Graceful shutdown initiated');

  const forceExitTimer = setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    stopEscalationScheduler();
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await disconnectDatabase();
    logger.info('Shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during shutdown');
    process.exit(1);
  }
}

async function start() {
  try {
    await connectDatabase(env.MONGODB_URI);
    const app = createApp(env);

    server = app.listen(env.PORT, () => {
      logger.info({ port: env.PORT, env: env.NODE_ENV }, 'CivicPulse backend listening');
    });

    startEscalationScheduler();

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    logger.error({ err }, 'Failed to start CivicPulse backend');
    process.exit(1);
  }
}

start();
