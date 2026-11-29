const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve(__dirname, '../.cache/mongodb-binaries');

const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const Area = require('../src/models/Area');
const { Report } = require('../src/models/Report');
const { Engagement } = require('../src/models/Engagement');
const Comment = require('../src/models/Comment');
const { User } = require('../src/models/User');
const engagementService = require('../src/services/engagementService');
const rankingService = require('../src/services/rankingService');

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

async function createAuthedUser(app, name, email) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/signup').send({
    name,
    email,
    password: 'StrongPassword1!',
  });
  return {
    agent,
    csrfToken: res.body.data.csrfToken,
    user: res.body.data.user,
  };
}

describe('Phase 2: Engagement, Anti-Brigading & Server Ranking', () => {
  let mongoServer;
  let app;
  let area;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    await Area.init();
    await Report.init();
    await Engagement.init();
    await Comment.init();
    await User.init();
    app = createApp({ ...testConfig, MONGODB_URI: mongoServer.getUri() });
  }, 120000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      Engagement.deleteMany({}),
      Comment.deleteMany({}),
      Report.deleteMany({}),
      Area.deleteMany({}),
      User.deleteMany({}),
    ]);
    area = await Area.create({ name: 'Indiranagar', city: 'Bengaluru', wardNumber: 1 });
  });

  test('supporting twice counts once and removing support decrements once', async () => {
    const userA = await createAuthedUser(app, 'User A', 'usera@example.com');
    const userB = await createAuthedUser(app, 'User B', 'userb@example.com');

    const report = await Report.create({
      title: 'Water leakage near park',
      description: 'Pipe leaking steadily since morning.',
      category: 'WATER',
      areaId: area._id,
    });

    const res1 = await userA.agent
      .post(`/api/v1/reports/${report._id}/support`)
      .set('X-CSRF-Token', userA.csrfToken);
    expect(res1.status).toBe(200);
    expect(res1.body.data.engagement.supportCount).toBe(1);
    expect(res1.body.data.newlyCreated).toBe(true);

    const res2 = await userA.agent
      .post(`/api/v1/reports/${report._id}/support`)
      .set('X-CSRF-Token', userA.csrfToken);
    expect(res2.status).toBe(200);
    expect(res2.body.data.engagement.supportCount).toBe(1);
    expect(res2.body.data.newlyCreated).toBe(false);

    const res3 = await userB.agent
      .post(`/api/v1/reports/${report._id}/support`)
      .set('X-CSRF-Token', userB.csrfToken);
    expect(res3.status).toBe(200);
    expect(res3.body.data.engagement.supportCount).toBe(2);

    const del1 = await userA.agent
      .delete(`/api/v1/reports/${report._id}/support`)
      .set('X-CSRF-Token', userA.csrfToken);
    expect(del1.status).toBe(200);
    expect(del1.body.data.engagement.supportCount).toBe(1);

    const del2 = await userA.agent
      .delete(`/api/v1/reports/${report._id}/support`)
      .set('X-CSRF-Token', userA.csrfToken);
    expect(del2.status).toBe(200);
    expect(del2.body.data.engagement.supportCount).toBe(1);
    expect(del2.body.data.removed).toBe(false);

    const storedSupports = await Engagement.countDocuments({
      reportId: report._id,
      type: 'SUPPORT',
    });
    expect(storedSupports).toBe(1);
  });

  test('comments allow multiple per user, paginate, and share counts once per user; counters match records & reconcile repairs drift', async () => {
    const userA = await createAuthedUser(app, 'User A', 'usera@example.com');
    const report = await Report.create({
      title: 'Damaged speed breaker',
      description: 'Unmarked broken speed breaker near school gate.',
      category: 'ROADS',
      areaId: area._id,
    });

    await userA.agent
      .post(`/api/v1/reports/${report._id}/comments`)
      .set('X-CSRF-Token', userA.csrfToken)
      .send({ body: 'First comment by user A' });
    await userA.agent
      .post(`/api/v1/reports/${report._id}/comments`)
      .set('X-CSRF-Token', userA.csrfToken)
      .send({ body: 'Second comment by user A' });

    const share1 = await userA.agent
      .post(`/api/v1/reports/${report._id}/share`)
      .set('X-CSRF-Token', userA.csrfToken);
    expect(share1.status).toBe(200);
    expect(share1.body.data.engagement.shareCount).toBe(1);

    const share2 = await userA.agent
      .post(`/api/v1/reports/${report._id}/share`)
      .set('X-CSRF-Token', userA.csrfToken);
    expect(share2.status).toBe(200);
    expect(share2.body.data.engagement.shareCount).toBe(1);
    expect(share2.body.data.newlyCreated).toBe(false);

    const commentsPage = await request(app)
      .get(`/api/v1/reports/${report._id}/comments`)
      .query({ page: 1, limit: 1 });
    expect(commentsPage.status).toBe(200);
    expect(commentsPage.body.data).toHaveLength(1);
    expect(commentsPage.body.data[0].authorName).toBe('User A');
    expect(commentsPage.body.pagination.total).toBe(2);

    const refreshed = await Report.findById(report._id).lean();
    expect(refreshed.engagement).toEqual({
      supportCount: 0,
      commentCount: 2,
      shareCount: 1,
    });

    await Report.updateOne(
      { _id: report._id },
      { $set: { 'engagement.commentCount': 99, 'engagement.supportCount': 42 } }
    );
    const reconcileReport = await engagementService.reconcileAllEngagement();
    expect(reconcileReport.mismatchesFound).toBe(1);
    const fixed = await Report.findById(report._id).lean();
    expect(fixed.engagement).toEqual({
      supportCount: 0,
      commentCount: 2,
      shareCount: 1,
    });
  });

  test('sort=prominent matches hand-calculated ranking order and newer report outranks older with equal engagement', async () => {
    const now = new Date();
    const threeHoursAgo = new Date(now.getTime() - 3 * 3600 * 1000);
    const eightHoursAgo = new Date(now.getTime() - 8 * 3600 * 1000);

    const rC = await Report.create({
      title: 'Case C older high engagement',
      description: 'Eight hour old report with high engagement.',
      category: 'ROADS',
      areaId: area._id,
      engagement: { supportCount: 10, commentCount: 5, shareCount: 2 },
      createdAt: eightHoursAgo,
    });
    const rB = await Report.create({
      title: 'Case B newer equal engagement',
      description: 'Three hour old report with equal engagement.',
      category: 'ROADS',
      areaId: area._id,
      engagement: { supportCount: 10, commentCount: 5, shareCount: 2 },
      createdAt: threeHoursAgo,
    });
    const rA = await Report.create({
      title: 'Case A fresh moderate engagement',
      description: 'Brand new report with moderate engagement.',
      category: 'ROADS',
      areaId: area._id,
      engagement: { supportCount: 1, commentCount: 1, shareCount: 1 },
      createdAt: now,
    });

    const scoreA = rankingService.computeRankingScore(rA, now, 1.5);
    const scoreB = rankingService.computeRankingScore(rB, now, 1.5);
    const scoreC = rankingService.computeRankingScore(rC, now, 1.5);
    expect(scoreA.prominence).toBe(6);
    expect(scoreA.ranking).toBeCloseTo(6.0, 4);
    expect(scoreB.prominence).toBe(26);
    expect(scoreB.ranking).toBeCloseTo(3.25, 4);
    expect(scoreC.prominence).toBe(26);
    expect(scoreC.ranking).toBeCloseTo(26 / 27, 4);

    const feedRes = await request(app)
      .get('/api/v1/reports')
      .query({ areaId: String(area._id), sort: 'prominent' });

    expect(feedRes.status).toBe(200);
    expect(feedRes.body.data.map((r) => r.id)).toEqual([
      String(rA._id),
      String(rB._id),
      String(rC._id),
    ]);
  });

  test('comment and share rate limits return 429', async () => {
    const spammer = await createAuthedUser(app, 'Spammer', 'spammer@example.com');
    const shareSpammer = await createAuthedUser(
      app,
      'Share Spammer',
      'sharespammer@example.com'
    );
    const report = await Report.create({
      title: 'Rate limit target report',
      description: 'Used to verify comment and share rate limits.',
      category: 'OTHER',
      areaId: area._id,
    });

    let commentStatus = 201;
    for (let i = 0; i < 25; i += 1) {
      const res = await spammer.agent
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('X-CSRF-Token', spammer.csrfToken)
        .send({ body: `Comment #${i}` });
      commentStatus = res.status;
      if (commentStatus === 429) break;
    }
    expect(commentStatus).toBe(429);

    let shareStatus = 200;
    for (let i = 0; i < 25; i += 1) {
      const res = await shareSpammer.agent
        .post(`/api/v1/reports/${report._id}/share`)
        .set('X-CSRF-Token', shareSpammer.csrfToken);
      shareStatus = res.status;
      if (shareStatus === 429) break;
    }
    expect(shareStatus).toBe(429);
  });

  test('500-support invariant: adding 500 supports flags burst but leaves credibility UNREVIEWED and resolution confidence 0', async () => {
    const supporter = await createAuthedUser(app, 'Supporter', 'supporter@example.com');
    const report = await Report.create({
      title: 'Popular unreviewed report invariant test',
      description: 'Adding 500 supports must never change credibility or resolution.',
      category: 'SANITATION',
      areaId: area._id,
    });

    const bulkEngagements = Array.from({ length: 500 }, () => ({
      reportId: report._id,
      userId: new mongoose.Types.ObjectId(),
      type: 'SUPPORT',
      createdAt: new Date(),
    }));
    await Engagement.insertMany(bulkEngagements);

    const res = await supporter.agent
      .post(`/api/v1/reports/${report._id}/support`)
      .set('X-CSRF-Token', supporter.csrfToken);

    expect(res.status).toBe(200);
    expect(res.body.data.engagement.supportCount).toBe(501);
    expect(res.body.data.burstFlagged).toBe(true);

    const updated = await Report.findById(report._id).lean();
    expect(updated.engagement.supportCount).toBe(501);
    expect(updated.antiBrigading.burstFlagged).toBe(true);
    expect(updated.credibility.state).toBe('UNREVIEWED');
    expect(updated.credibility.score).toBe(0);
    expect(updated.resolution.confidence).toBe(0);
  });
});
