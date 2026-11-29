const path = require('path');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve(__dirname, '../.cache/mongodb-binaries');

const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const Area = require('../src/models/Area');
const { User } = require('../src/models/User');
const { Report } = require('../src/models/Report');
const { seedDemoData } = require('../scripts/seed');

const testConfig = {
  PORT: 4000,
  NODE_ENV: 'test',
  FRONTEND_URL: 'http://localhost:3000',
  ACCESS_TOKEN_SECRET: 'test-access-token-secret-123456',
  SESSION_SECRET: 'test-session-secret-1234567890',
  UPLOAD_PROVIDER: 'local',
  UPLOAD_DIRECTORY: './uploads',
  MAX_UPLOAD_MB: 5,
};

describe('Phase 9: Hardening, Readiness, Seed Integrity & Public Privacy', () => {
  let mongoServer;
  let mongoUri;
  let app;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    mongoUri = mongoServer.getUri();
    await connectDatabase(mongoUri);
    app = createApp({ ...testConfig, MONGODB_URI: mongoUri });
  }, 120000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
  });

  test('GET /api/v1/ready returns 200 when connected and 503 when disconnected', async () => {
    const ok = await request(app).get('/api/v1/ready');
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('ready');

    await disconnectDatabase();
    const down = await request(app).get('/api/v1/ready');
    expect(down.status).toBe(503);
    expect(down.body.status).toBe('not_ready');

    await connectDatabase(mongoUri);
  });

  test('seedDemoData populates 3 wards, all 7 roles, 20 reports, and refuses production; public routes never leak PII or exact coordinates', async () => {
    const summary = await seedDemoData();
    expect(summary.areasCount).toBe(3);
    expect(summary.usersCount).toBe(10);
    expect(summary.reportsCount).toBe(20);

    const areas = await Area.find().lean();
    const ward1 = areas.find((a) => a.wardNumber === 1);

    const feed = await request(app).get('/api/v1/reports?limit=50');
    expect(feed.status).toBe(200);
    expect(feed.body.data.length).toBeGreaterThanOrEqual(15);

    const scorecard = await request(app)
      .get('/api/v1/scorecard')
      .query({ areaId: String(ward1._id) });
    expect(scorecard.status).toBe(200);

    const serializedPublic = JSON.stringify([feed.body, scorecard.body]);
    expect(serializedPublic).not.toContain('passwordHash');
    expect(serializedPublic).not.toContain('@civicpulse.dev');
    expect(serializedPublic).not.toContain('77.6412');
    expect(serializedPublic).not.toContain('12.9784');

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(seedDemoData()).rejects.toThrow(/production/i);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  test('production error handler omits internal details and stack traces', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const badJson = await request(app)
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{bad-json');
      expect(badJson.status).toBe(400);
      expect(badJson.body.error.stack).toBeUndefined();
      expect(badJson.body.error.detail).toBeUndefined();
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
