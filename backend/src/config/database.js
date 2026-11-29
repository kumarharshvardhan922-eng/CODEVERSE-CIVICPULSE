const mongoose = require('mongoose');
const logger = require('../utils/logger');

/**
 * Connects Mongoose to MongoDB with sensible timeouts.
 */
async function connectDatabase(mongoUri) {
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to connect to the database');
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });

  logger.info({ host: mongoose.connection.host, name: mongoose.connection.name }, 'Connected to MongoDB');
  return mongoose.connection;
}

/**
 * Closes the active Mongoose connection cleanly during shutdown.
 */
async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}

function getDatabaseStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'unknown';
}

module.exports = {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
};
