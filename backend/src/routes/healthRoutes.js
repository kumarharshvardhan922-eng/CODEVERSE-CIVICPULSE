const express = require('express');
const mongoose = require('mongoose');
const { getDatabaseStatus } = require('../config/database');

const router = express.Router();

router.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'civicpulse-backend',
    database: getDatabaseStatus(),
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

router.get('/ready', async (_req, res) => {
  const isConnected = mongoose.connection.readyState === 1;
  if (!isConnected) {
    return res.status(503).json({
      status: 'not_ready',
      database: getDatabaseStatus(),
      timestamp: new Date().toISOString(),
    });
  }
  try {
    await mongoose.connection.db.admin().ping();
    return res.status(200).json({
      status: 'ready',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (_err) {
    return res.status(503).json({
      status: 'not_ready',
      database: 'unreachable',
      timestamp: new Date().toISOString(),
    });
  }
});

module.exports = router;
