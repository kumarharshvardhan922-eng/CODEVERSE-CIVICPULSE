const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve(__dirname, '../.cache/mongodb-binaries');

const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const Area = require('../src/models/Area');
const { Report } = require('../src/models/Report');
const { User } = require('../src/models/User');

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

async function createAuthedAgent(app, email = 'citizen@example.com') {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/signup').send({
    name: 'Test Citizen',
    email,
    password: 'StrongPassword1!',
  });
  return { agent, csrfToken: res.body.data.csrfToken, user: res.body.data.user };
}

describe('Phase 1 APIs & Persistence (with Phase 3 Auth)', () => {
  let mongoServer;
  let mongoUri;
  let app;
  let areaA;
  let areaB;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    mongoUri = mongoServer.getUri();
    await connectDatabase(mongoUri);
    await Area.init();
    await Report.init();
    await User.init();
    app = createApp({ ...testConfig, MONGODB_URI: mongoUri });
  }, 120000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([Report.deleteMany({}), Area.deleteMany({}), User.deleteMany({})]);
    areaA = await Area.create({
      name: 'Indiranagar',
      city: 'Bengaluru',
      wardNumber: 1,
    });
    areaB = await Area.create({
      name: 'Koramangala',
      city: 'Bengaluru',
      wardNumber: 2,
    });
  });

  test('GET /api/v1/health returns 200 with connected database status', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(typeof res.body.timestamp).toBe('string');
  });

  test('GET /api/v1/areas returns persisted areas', async () => {
    const res = await request(app).get('/api/v1/areas');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0].name).toBe('Indiranagar');
  });

  test('valid create persists and returns approximate coordinates only', async () => {
    const { agent, csrfToken, user } = await createAuthedAgent(app);
    const payload = {
      title: 'Broken water main near 12th Main',
      description: 'Water has been flooding the lane since early morning.',
      category: 'WATER',
      areaId: String(areaA._id),
      location: {
        type: 'Point',
        coordinates: [77.641234, 12.978456],
      },
    };

    const createRes = await agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', csrfToken)
      .send(payload);
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.id).toBeTruthy();
    expect(createRes.body.data.status).toBe('REPORTED');
    expect(createRes.body.data.createdBy).toEqual({
      id: user.id,
      displayName: 'Test Citizen',
    });
    expect(createRes.body.data.location).toBeUndefined();
    expect(createRes.body.data.approximateLocation).toEqual({
      type: 'Point',
      coordinates: [77.64, 12.98],
      precision: 'approximate',
    });

    const getRes = await request(app).get(`/api/v1/reports/${createRes.body.data.id}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.title).toBe(payload.title);
    expect(getRes.body.data.approximateLocation.coordinates).toEqual([77.64, 12.98]);
  });

  test('missing title returns a 400 validation error', async () => {
    const { agent, csrfToken } = await createAuthedAgent(app);
    const res = await agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', csrfToken)
      .send({
        description: 'Valid description longer than ten characters.',
        category: 'ROADS',
        areaId: String(areaA._id),
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.some((d) => d.field === 'title')).toBe(true);
  });

  test('client-sent status, counters, credibility, and resolution are ignored', async () => {
    const { agent, csrfToken, user } = await createAuthedAgent(app);
    const res = await agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', csrfToken)
      .send({
        title: 'Streetlight outage near park',
        description: 'Three streetlights have been out for over four days.',
        category: 'ELECTRICITY',
        areaId: String(areaA._id),
        status: 'VERIFIED_RESOLVED',
        createdBy: String(new mongoose.Types.ObjectId()),
        credibility: { score: 0.99, state: 'SUPPORTED' },
        resolution: { confidence: 1, verifiedBy: [String(new mongoose.Types.ObjectId())] },
        engagement: { supportCount: 500, commentCount: 99, shareCount: 40 },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('REPORTED');
    expect(res.body.data.createdBy.id).toBe(user.id);
    expect(res.body.data.credibility).toEqual({ score: 0, state: 'UNREVIEWED' });
    expect(res.body.data.resolution).toMatchObject({
      confidence: 0,
      mode: 'NONE',
      verifiedBy: [],
    });
    expect(res.body.data.engagement).toEqual({
      supportCount: 0,
      commentCount: 0,
      shareCount: 0,
    });
  });

  test('feed returns only the requested area and supports category filter + pagination', async () => {
    await Report.create([
      {
        title: 'Pothole in Indiranagar',
        description: 'Large pothole near metro pillar 42.',
        category: 'ROADS',
        areaId: areaA._id,
      },
      {
        title: 'Garbage pile in Indiranagar',
        description: 'Waste has not been collected for two days.',
        category: 'SANITATION',
        areaId: areaA._id,
      },
      {
        title: 'Broken pipe in Koramangala',
        description: 'Major leak on 80 Feet Road crossing.',
        category: 'WATER',
        areaId: areaB._id,
      },
    ]);

    const areaARes = await request(app)
      .get('/api/v1/reports')
      .query({ areaId: String(areaA._id), sort: 'latest', limit: 10, page: 1 });

    expect(areaARes.status).toBe(200);
    expect(areaARes.body.data).toHaveLength(2);
    expect(areaARes.body.data.every((r) => r.areaId === String(areaA._id))).toBe(true);
    expect(areaARes.body.pagination.total).toBe(2);

    const catRes = await request(app)
      .get('/api/v1/reports')
      .query({ areaId: String(areaA._id), category: 'ROADS' });

    expect(catRes.status).toBe(200);
    expect(catRes.body.data).toHaveLength(1);
    expect(catRes.body.data[0].category).toBe('ROADS');
  });

  test('invalid areaId is rejected on create and feed', async () => {
    const { agent, csrfToken } = await createAuthedAgent(app);
    const malformedCreate = await agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', csrfToken)
      .send({
        title: 'Malformed area id test',
        description: 'Testing malformed area id rejection on create.',
        category: 'OTHER',
        areaId: 'not-an-object-id',
      });
    expect(malformedCreate.status).toBe(400);
    expect(malformedCreate.body.error.code).toBe('VALIDATION_ERROR');

    const nonExistentId = new mongoose.Types.ObjectId().toString();
    const missingAreaCreate = await agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', csrfToken)
      .send({
        title: 'Non-existent area id test',
        description: 'Testing valid-format but non-existent areaId rejection.',
        category: 'OTHER',
        areaId: nonExistentId,
      });
    expect(missingAreaCreate.status).toBe(400);
    expect(missingAreaCreate.body.error.code).toBe('INVALID_AREA');

    const invalidFeed = await request(app)
      .get('/api/v1/reports')
      .query({ areaId: nonExistentId });
    expect(invalidFeed.status).toBe(400);
    expect(invalidFeed.body.error.code).toBe('INVALID_AREA');
  });

  test('restart persistence: report survives database disconnect and reconnect', async () => {
    const { agent, csrfToken } = await createAuthedAgent(app);
    const createRes = await agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', csrfToken)
      .send({
        title: 'Persistence check report',
        description: 'Verifying data remains stored across database reconnects.',
        category: 'ROADS',
        areaId: String(areaA._id),
      });
    expect(createRes.status).toBe(201);
    const createdId = createRes.body.data.id;

    await disconnectDatabase();
    await connectDatabase(mongoUri);
    const restartedApp = createApp({ ...testConfig, MONGODB_URI: mongoUri });

    const fetchRes = await request(restartedApp).get(`/api/v1/reports/${createdId}`);
    expect(fetchRes.status).toBe(200);
    expect(fetchRes.body.data.id).toBe(createdId);
    expect(fetchRes.body.data.title).toBe('Persistence check report');
  });

  test('cursor pagination works and unknown report returns 404', async () => {
    const r1 = await Report.create({
      title: 'First report item',
      description: 'First report item description for cursor test.',
      category: 'ROADS',
      areaId: areaA._id,
    });
    const r2 = await Report.create({
      title: 'Second report item',
      description: 'Second report item description for cursor test.',
      category: 'ROADS',
      areaId: areaA._id,
    });

    const page1 = await request(app)
      .get('/api/v1/reports')
      .query({ areaId: String(areaA._id), limit: 1 });
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(1);
    expect(page1.body.data[0].id).toBe(String(r2._id));
    expect(page1.body.pagination.hasNextPage).toBe(true);

    const page2 = await request(app)
      .get('/api/v1/reports')
      .query({
        areaId: String(areaA._id),
        limit: 1,
        cursor: page1.body.pagination.nextCursor,
      });
    expect(page2.status).toBe(200);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.data[0].id).toBe(String(r1._id));

    const missingId = new mongoose.Types.ObjectId().toString();
    const notFoundRes = await request(app).get(`/api/v1/reports/${missingId}`);
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error.code).toBe('NOT_FOUND');
  });
});
