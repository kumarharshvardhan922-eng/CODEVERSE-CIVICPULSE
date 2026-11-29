const path = require('path');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve(__dirname, '../.cache/mongodb-binaries');

const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const Area = require('../src/models/Area');
const { Report } = require('../src/models/Report');
const { User } = require('../src/models/User');
const { Validation } = require('../src/models/Validation');
const { Flag } = require('../src/models/Flag');
const Endorsement = require('../src/models/Endorsement');
const AuditLog = require('../src/models/AuditLog');
const credibilityService = require('../src/services/credibilityService');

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

describe('Phase 5: Credibility Engine, Duplicates, Abuse Controls & Moderation', () => {
  let mongoServer;
  let app;
  let areaA;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    testConfig.MONGODB_URI = mongoServer.getUri();
    await connectDatabase(testConfig.MONGODB_URI);
    await Promise.all([
      Area.init(),
      Report.init(),
      User.init(),
      Validation.init(),
      Flag.init(),
      Endorsement.init(),
    ]);
    app = createApp(testConfig);
  }, 120000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
  });

  async function createAndLogin({
    name,
    email,
    role = 'user',
    authorityLevel = null,
    areaId = null,
    organization = null,
    createdAt = new Date(Date.now() - 30 * 24 * 3600 * 1000),
  }) {
    const hash = await bcrypt.hash('StrongPass1!', 12);
    const doc = await User.create({
      name,
      email,
      passwordHash: hash,
      role,
      authorityLevel,
      areaId,
      organization,
      approvalStatus: 'approved',
      isEmailVerified: true,
      createdAt,
    });
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/v1/auth/login').send({
      email,
      password: 'StrongPass1!',
    });
    return {
      agent,
      csrfToken: loginRes.body.data.csrfToken,
      user: { ...loginRes.body.data.user, _id: doc._id },
    };
  }

  beforeEach(async () => {
    await Promise.all([
      Validation.deleteMany({}),
      Flag.deleteMany({}),
      Endorsement.deleteMany({}),
      Report.deleteMany({}),
      Area.deleteMany({}),
      User.deleteMany({}),
    ]);
    if (AuditLog.collection) await AuditLog.collection.deleteMany({});
    areaA = await Area.create({ name: 'Indiranagar', city: 'Bengaluru', wardNumber: 1 });
  });

  test('worked credibility formula examples pass exactly and renormalization handles null P', () => {
    const ex1 = credibilityService.computeCredibilityScore({
      E: 0.90,
      V: 0.80,
      T: 0.80,
      P: 0.65,
    });
    expect(ex1).toBe(0.82);

    const ex2 = credibilityService.computeCredibilityScore({
      E: 0.50,
      V: 0.10,
      T: 0.10,
      P: 0.20,
    });
    expect(ex2).toBe(0.25);

    const noLoc = credibilityService.computeCredibilityScore({
      E: 1,
      V: 1,
      T: 1,
      P: null,
    });
    expect(noLoc).toBe(1);
  });

  test('reporter cannot validate own report, duplicate user validation counts once, engagement never changes score, and stakeholder can endorse without inflating V', async () => {
    const reporter = await createAndLogin({
      name: 'Reporter',
      email: 'rep@example.com',
      areaId: areaA._id,
    });
    const validator = await createAndLogin({
      name: 'Validator 1',
      email: 'v1@example.com',
      areaId: areaA._id,
    });
    const stakeholder = await createAndLogin({
      name: 'Clean City NGO',
      email: 'ngo@example.com',
      role: 'stakeholder',
      areaId: areaA._id,
      organization: { name: 'Clean City NGO', type: 'NGO' },
    });

    const createRes = await reporter.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', reporter.csrfToken)
      .send({
        title: 'Broken drainage grating on 5th Cross',
        description: 'Iron grating has collapsed leaving an open pit.',
        category: 'SANITATION',
        areaId: String(areaA._id),
      });
    const reportId = createRes.body.data.id;

    // Reporter cannot validate own report
    const selfVal = await reporter.agent
      .post(`/api/v1/reports/${reportId}/validate`)
      .set('X-CSRF-Token', reporter.csrfToken)
      .send({ kind: 'CONFIRMS_ISSUE' });
    expect(selfVal.status).toBe(403);

    // Stakeholder cannot validate
    const stakeVal = await stakeholder.agent
      .post(`/api/v1/reports/${reportId}/validate`)
      .set('X-CSRF-Token', stakeholder.csrfToken)
      .send({ kind: 'CONFIRMS_ISSUE' });
    expect(stakeVal.status).toBe(403);

    // Validator validates twice -> counts once
    const val1 = await validator.agent
      .post(`/api/v1/reports/${reportId}/validate`)
      .set('X-CSRF-Token', validator.csrfToken)
      .send({ kind: 'CONFIRMS_ISSUE' });
    expect(val1.status).toBe(200);
    expect(val1.body.data.newlyCreated).toBe(true);
    const scoreAfterFirstVal = val1.body.data.credibility.score;

    const val2 = await validator.agent
      .post(`/api/v1/reports/${reportId}/validate`)
      .set('X-CSRF-Token', validator.csrfToken)
      .send({ kind: 'CONFIRMS_ISSUE' });
    expect(val2.status).toBe(200);
    expect(val2.body.data.newlyCreated).toBe(false);
    expect(val2.body.data.credibility.score).toBe(scoreAfterFirstVal);

    // Engagement changes never alter credibility score
    await validator.agent
      .post(`/api/v1/reports/${reportId}/support`)
      .set('X-CSRF-Token', validator.csrfToken);
    await validator.agent
      .post(`/api/v1/reports/${reportId}/comments`)
      .set('X-CSRF-Token', validator.csrfToken)
      .send({ body: 'Engagement comment' });
    await validator.agent
      .post(`/api/v1/reports/${reportId}/share`)
      .set('X-CSRF-Token', validator.csrfToken);

    const afterEngagement = await request(app).get(`/api/v1/reports/${reportId}`);
    expect(afterEngagement.body.data.credibility.score).toBe(scoreAfterFirstVal);

    // Stakeholder can endorse publicly and credibility stays unchanged
    const endorseRes = await stakeholder.agent
      .post(`/api/v1/reports/${reportId}/endorse`)
      .set('X-CSRF-Token', stakeholder.csrfToken)
      .send({ note: 'Verified by ward volunteer team' });
    expect(endorseRes.status).toBe(200);
    expect(endorseRes.body.data.endorsements[0].organizationName).toBe('Clean City NGO');
    expect(endorseRes.body.data.credibility.score).toBe(scoreAfterFirstVal);
  });

  test('burst of new accounts yields low T and stays UNREVIEWED; organic spread reaches SUPPORTED and triggers VALIDATED', async () => {
    const reporter = await createAndLogin({
      name: 'Reporter',
      email: 'rep2@example.com',
      areaId: areaA._id,
    });
    const rBurst = await Report.create({
      title: 'Burst test issue',
      description: 'Testing sudden burst of new accounts.',
      category: 'ROADS',
      areaId: areaA._id,
      createdBy: reporter.user.id,
    });

    const now = new Date();
    for (let i = 0; i < 3; i += 1) {
      const newUser = await createAndLogin({
        name: `NewAcct ${i}`,
        email: `new${i}@example.com`,
        areaId: areaA._id,
        createdAt: now, // brand new < 7 days
      });
      await newUser.agent
        .post(`/api/v1/reports/${rBurst._id}/validate`)
        .set('X-CSRF-Token', newUser.csrfToken)
        .send({ kind: 'CONFIRMS_ISSUE' });
    }

    const burstCheck = await Report.findById(rBurst._id).lean();
    expect(burstCheck.credibility.state).toBe('UNREVIEWED');
    expect(burstCheck.status).toBe('REPORTED');
    expect(burstCheck.credibility.score).toBeLessThan(0.6);

    // Flagged votes weigh less than unflagged organic votes
    const flaggedVal = await Validation.findOne({ reportId: rBurst._id }).lean();
    expect(flaggedVal.integrityFlags.newAccountFlagged).toBe(true);
    expect(flaggedVal.integrityFlags.sameIpClusterFlagged).toBe(true);
    expect(credibilityService.getValidatorWeight(flaggedVal)).toBe(0.25);

    // Organic spread of 3 established accounts over 12+ hours -> SUPPORTED -> VALIDATED
    const rOrganic = await Report.create({
      title: 'Organic spread issue',
      description: 'Testing organic spread of established citizen validators.',
      category: 'ROADS',
      areaId: areaA._id,
      createdBy: reporter.user.id,
    });

    const orgOffsetsHours = [24, 12, 0];
    for (let i = 0; i < 3; i += 1) {
      const est = await createAndLogin({
        name: `Est ${i}`,
        email: `est${i}@example.com`,
        areaId: areaA._id,
      });
      await Validation.create({
        reportId: rOrganic._id,
        userId: est.user.id,
        kind: 'CONFIRMS_ISSUE',
        createdAt: new Date(now.getTime() - orgOffsetsHours[i] * 3600 * 1000),
      });
    }

    const recalc = await credibilityService.recalculateCredibility(rOrganic._id, now);
    expect(recalc.credibility.state).toBe('SUPPORTED');
    expect(recalc.credibility.score).toBeGreaterThanOrEqual(0.6);

    const validatedReport = await Report.findById(rOrganic._id).lean();
    expect(validatedReport.status).toBe('VALIDATED');
  });

  test('duplicate detection + moderator merge carries unique supporters without raising credibility; moderation controls work and resident gets 403', async () => {
    const citizen = await createAndLogin({
      name: 'Citizen',
      email: 'cit@example.com',
      areaId: areaA._id,
    });
    const citizen2 = await createAndLogin({
      name: 'Citizen 2',
      email: 'cit2@example.com',
      areaId: areaA._id,
    });
    const moderator = await createAndLogin({
      name: 'Moderator',
      email: 'mod@example.com',
      role: 'authority',
      authorityLevel: 'moderator',
    });

    const primaryRes = await citizen.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', citizen.csrfToken)
      .send({
        title: 'Overflowing garbage bin near Indiranagar market',
        description: 'Garbage bags are spilling onto the footpath near the main gate.',
        category: 'SANITATION',
        areaId: String(areaA._id),
      });
    const primaryId = primaryRes.body.data.id;

    // Duplicate created shortly after suggests primaryId
    const dupRes = await citizen2.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', citizen2.csrfToken)
      .send({
        title: 'Overflowing garbage bin at Indiranagar market gate',
        description: 'Garbage bags spilling onto the footpath near market gate.',
        category: 'SANITATION',
        areaId: String(areaA._id),
      });
    const dupId = dupRes.body.data.id;
    expect(dupRes.body.data.suggestedDuplicates.some((d) => d.id === primaryId)).toBe(true);

    // Support both (citizen supports primary AND dup -> deduplicated to 2 unique total, not 3)
    await citizen.agent
      .post(`/api/v1/reports/${primaryId}/support`)
      .set('X-CSRF-Token', citizen.csrfToken);
    await citizen.agent
      .post(`/api/v1/reports/${dupId}/support`)
      .set('X-CSRF-Token', citizen.csrfToken);
    await citizen2.agent
      .post(`/api/v1/reports/${dupId}/support`)
      .set('X-CSRF-Token', citizen2.csrfToken);

    // Resident cannot call moderation routes
    const resQueue = await citizen.agent.get('/api/v1/moderation/queue');
    expect(resQueue.status).toBe(403);
    const resMerge = await citizen.agent
      .post(`/api/v1/reports/${primaryId}/merge`)
      .set('X-CSRF-Token', citizen.csrfToken)
      .send({ duplicateReportId: dupId });
    expect(resMerge.status).toBe(403);

    // Moderator merges duplicate into primary
    const mergeRes = await moderator.agent
      .post(`/api/v1/reports/${primaryId}/merge`)
      .set('X-CSRF-Token', moderator.csrfToken)
      .send({ duplicateReportId: dupId, reason: 'Same market bin issue' });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.data.primaryEngagement.supportCount).toBe(2);

    const mergedPrimary = await Report.findById(primaryId).lean();
    expect(mergedPrimary.credibility.score).toBe(0);
    expect(mergedPrimary.credibility.state).toBe('UNREVIEWED');

    // Flag and moderate (remove_content hides publicly but stays stored in DB)
    const flagRes = await citizen2.agent
      .post(`/api/v1/reports/${primaryId}/flag`)
      .set('X-CSRF-Token', citizen2.csrfToken)
      .send({ reason: 'SPAM', details: 'Test moderation flag' });
    expect(flagRes.status).toBe(201);

    const queueRes = await moderator.agent.get('/api/v1/moderation/queue');
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.flaggedItems).toHaveLength(1);

    const hideRes = await moderator.agent
      .post(`/api/v1/moderation/${primaryId}/decision`)
      .set('X-CSRF-Token', moderator.csrfToken)
      .send({ decision: 'remove_content', reason: 'Confirmed spam test' });
    expect(hideRes.status).toBe(200);
    expect(hideRes.body.data.isHidden).toBe(true);

    const publicGet = await request(app).get(`/api/v1/reports/${primaryId}`);
    expect(publicGet.status).toBe(404);
    const storedInDb = await Report.findById(primaryId).lean();
    expect(storedInDb).toBeTruthy();
    expect(storedInDb.isHidden).toBe(true);

    // Restore makes it visible again
    const restoreRes = await moderator.agent
      .post(`/api/v1/moderation/${primaryId}/decision`)
      .set('X-CSRF-Token', moderator.csrfToken)
      .send({ decision: 'restore', reason: 'False alarm' });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.isHidden).toBe(false);
  });
});
