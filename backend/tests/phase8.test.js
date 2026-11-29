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
const { StatusHistory } = require('../src/models/StatusHistory');
const { Notification } = require('../src/models/Notification');
const AuditLog = require('../src/models/AuditLog');
const escalationService = require('../src/services/escalationService');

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

describe('Phase 8: Authority Queue, Escalation, Scorecard, Stakeholder Analytics & Notifications', () => {
  let mongoServer;
  let app;
  let areaA;
  let areaB;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    testConfig.MONGODB_URI = mongoServer.getUri();
    await connectDatabase(testConfig.MONGODB_URI);
    await Promise.all([
      Area.init(),
      Report.init(),
      User.init(),
      StatusHistory.init(),
      Notification.init(),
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
    scopeAreas = [],
    departments = [],
  }) {
    const hash = await bcrypt.hash('StrongPass1!', 12);
    const doc = await User.create({
      name,
      email,
      passwordHash: hash,
      role,
      authorityLevel,
      areaId,
      scope: { areaIds: scopeAreas, departments },
      approvalStatus: 'approved',
      isEmailVerified: true,
    });
    const agent = request.agent(app);
    const res = await agent.post('/api/v1/auth/login').send({
      email,
      password: 'StrongPass1!',
    });
    return {
      agent,
      csrfToken: res.body.data.csrfToken,
      user: { ...res.body.data.user, _id: doc._id },
    };
  }

  beforeEach(async () => {
    await Promise.all([
      Notification.deleteMany({}),
      Report.deleteMany({}),
      Area.deleteMany({}),
      User.deleteMany({}),
    ]);
    if (StatusHistory.collection) await StatusHistory.collection.deleteMany({});
    if (AuditLog.collection) await AuditLog.collection.deleteMany({});

    areaA = await Area.create({ name: 'Indiranagar', city: 'Bengaluru', wardNumber: 1 });
    areaB = await Area.create({ name: 'Koramangala', city: 'Bengaluru', wardNumber: 2 });
  });

  test('escalation fires at 72h, 7d, and 15d thresholds idempotently (exactly once per level) and creates AuditLog + Notifications', async () => {
    const deptHead = await createAndLogin({
      name: 'Dept Head',
      email: 'dh@example.com',
      role: 'authority',
      authorityLevel: 'department_head',
      scopeAreas: [areaA._id],
    });
    const commissioner = await createAndLogin({
      name: 'Commissioner',
      email: 'comm@example.com',
      role: 'authority',
      authorityLevel: 'commissioner',
      scopeAreas: [areaA._id],
    });

    const t0 = new Date('2026-01-01T00:00:00.000Z');
    const report = await Report.create({
      title: 'Unacknowledged water leak',
      description: 'Testing multi-threshold SLA escalations.',
      category: 'WATER',
      areaId: areaA._id,
      status: 'REPORTED',
      createdAt: t0,
    });

    // Before 72h: nothing fires
    expect(
      await escalationService.evaluateEscalations(new Date(t0.getTime() + 48 * 3600 * 1000))
    ).toHaveLength(0);

    // At 73h: UNACK_72H fires once (and repeating does not fire again)
    const at73h = new Date(t0.getTime() + 73 * 3600 * 1000);
    const run73a = await escalationService.evaluateEscalations(at73h);
    expect(run73a.map((e) => e.level)).toEqual(['UNACK_72H']);
    const run73b = await escalationService.evaluateEscalations(at73h);
    expect(run73b).toHaveLength(0);

    // At 7 days (168h): UNRESOLVED_7D fires once
    const at7d = new Date(t0.getTime() + 7 * 24 * 3600 * 1000);
    const run7da = await escalationService.evaluateEscalations(at7d);
    expect(run7da.map((e) => e.level)).toEqual(['UNRESOLVED_7D']);
    expect(await escalationService.evaluateEscalations(at7d)).toHaveLength(0);

    // At 15 days (360h): UNRESOLVED_15D fires once to commissioner
    const at15d = new Date(t0.getTime() + 15 * 24 * 3600 * 1000);
    const run15da = await escalationService.evaluateEscalations(at15d);
    expect(run15da.map((e) => e.level)).toEqual(['UNRESOLVED_15D']);
    expect(await escalationService.evaluateEscalations(at15d)).toHaveLength(0);

    const dhNotifs = await deptHead.agent.get('/api/v1/notifications');
    expect(dhNotifs.status).toBe(200);
    expect(dhNotifs.body.data).toHaveLength(2);
    expect(dhNotifs.body.meta.unreadCount).toBe(2);

    // Mark notification read
    const readRes = await deptHead.agent
      .post(`/api/v1/notifications/${dhNotifs.body.data[0].id}/read`)
      .set('X-CSRF-Token', deptHead.csrfToken);
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.isRead).toBe(true);

    const commNotifs = await commissioner.agent.get('/api/v1/notifications');
    expect(commNotifs.body.data).toHaveLength(1);
    expect(commNotifs.body.data[0].type).toBe('ESCALATION');

    const auditCount = await AuditLog.countDocuments({
      action: 'SLA_ESCALATION',
      targetId: String(report._id),
    });
    expect(auditCount).toBe(3);
  });

  test('authority queue returns only in-scope issues ranked by credibility, severity, and age', async () => {
    const officerA = await createAndLogin({
      name: 'Officer A',
      email: 'offa@example.com',
      role: 'authority',
      authorityLevel: 'ward_officer',
      scopeAreas: [areaA._id],
    });

    const oldTime = new Date(Date.now() - 10 * 3600 * 1000);
    const rLow = await Report.create({
      title: 'Low credibility roads',
      description: 'Report in area A with lower credibility.',
      category: 'ROADS',
      areaId: areaA._id,
      credibility: { score: 0.2, state: 'UNREVIEWED' },
      createdAt: oldTime,
    });
    const rHigh = await Report.create({
      title: 'High credibility electricity',
      description: 'Report in area A with higher credibility and severity.',
      category: 'ELECTRICITY',
      areaId: areaA._id,
      credibility: { score: 0.8, state: 'SUPPORTED' },
      createdAt: oldTime,
    });
    await Report.create({
      title: 'Area B issue out of scope',
      description: 'Officer A must never see Area B.',
      category: 'WATER',
      areaId: areaB._id,
      credibility: { score: 0.9, state: 'SUPPORTED' },
    });

    const queueRes = await officerA.agent.get('/api/v1/authority/queue');
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.map((r) => r.id)).toEqual([
      String(rHigh._id),
      String(rLow._id),
    ]);
    expect(queueRes.body.data[0].sla.needsAcknowledgement).toBe(true);
  });

  test('public scorecard medians match hand-computed values on seeded dataset', async () => {
    const base = new Date('2026-02-01T00:00:00.000Z');

    // Report 1: acked in 2h, resolved in 10h, confirmed by citizen
    const r1 = await Report.create({
      title: 'Scorecard R1',
      description: 'Resolved in 10 hours after 2h ack.',
      category: 'ROADS',
      areaId: areaA._id,
      status: 'VERIFIED_RESOLVED',
      resolution: { verifiedBy: [areaA._id], mode: 'COMMUNITY_VERIFIED', confidence: 1 },
      createdAt: base,
    });
    await StatusHistory.create([
      {
        reportId: r1._id,
        oldStatus: 'REPORTED',
        newStatus: 'ACKNOWLEDGED',
        actorRole: 'ward_officer',
        createdAt: new Date(base.getTime() + 2 * 3600 * 1000),
      },
      {
        reportId: r1._id,
        oldStatus: 'PENDING_CONFIRMATION',
        newStatus: 'VERIFIED_RESOLVED',
        actorRole: 'system',
        createdAt: new Date(base.getTime() + 10 * 3600 * 1000),
      },
    ]);

    // Report 2: acked in 6h, resolved in 20h, confirmed by citizen
    const r2 = await Report.create({
      title: 'Scorecard R2',
      description: 'Resolved in 20 hours after 6h ack.',
      category: 'WATER',
      areaId: areaA._id,
      status: 'VERIFIED_RESOLVED',
      resolution: { verifiedBy: [areaA._id], mode: 'COMMUNITY_VERIFIED', confidence: 1 },
      createdAt: base,
    });
    await StatusHistory.create([
      {
        reportId: r2._id,
        oldStatus: 'REPORTED',
        newStatus: 'ACKNOWLEDGED',
        actorRole: 'ward_officer',
        createdAt: new Date(base.getTime() + 6 * 3600 * 1000),
      },
      {
        reportId: r2._id,
        oldStatus: 'PENDING_CONFIRMATION',
        newStatus: 'VERIFIED_RESOLVED',
        actorRole: 'system',
        createdAt: new Date(base.getTime() + 20 * 3600 * 1000),
      },
    ]);

    // Report 3: never acknowledged (REPORTED)
    await Report.create({
      title: 'Scorecard R3',
      description: 'Never acknowledged report.',
      category: 'SANITATION',
      areaId: areaA._id,
      status: 'REPORTED',
      createdAt: base,
    });

    // Hand computation:
    // Ack hours: [2, 6] -> median = 4
    // Resolution hours: [10, 20] -> median = 15
    // Never acked share: 1 / 3 = 0.3333
    // Citizen confirmed share: 2 / 2 = 1
    // Reopen rate: 0
    const scRes = await request(app)
      .get('/api/v1/scorecard')
      .query({ areaId: String(areaA._id) });
    expect(scRes.status).toBe(200);
    expect(scRes.body.data.totalReports).toBe(3);
    expect(scRes.body.data.medianTimeToAckHours).toBe(4);
    expect(scRes.body.data.medianTimeToResolutionHours).toBe(15);
    expect(scRes.body.data.neverAcknowledgedShare).toBe(0.3333);
    expect(scRes.body.data.citizenConfirmedShare).toBe(1);
    expect(scRes.body.data.reopenRate).toBe(0);
    expect(scRes.body.data.countsByStatus.VERIFIED_RESOLVED).toBe(2);
    expect(scRes.body.data.countsByStatus.REPORTED).toBe(1);
  });

  test('stakeholder analytics enforces approved area scope and CSV export contains zero personal fields', async () => {
    const stakeholder = await createAndLogin({
      name: 'Ward 1 NGO',
      email: 'ngo@example.com',
      role: 'stakeholder',
      scopeAreas: [areaA._id],
    });

    await Report.create({
      title: 'Approved ward report',
      description: 'In areaA for stakeholder analytics.',
      category: 'ROADS',
      areaId: areaA._id,
      location: { type: 'Point', coordinates: [77.641234, 12.978456] },
    });

    // Requesting out-of-scope areaB is rejected (403)
    const denied = await stakeholder.agent
      .get('/api/v1/stakeholder/analytics')
      .query({ areaId: String(areaB._id) });
    expect(denied.status).toBe(403);

    const okJson = await stakeholder.agent.get('/api/v1/stakeholder/analytics');
    expect(okJson.status).toBe(200);
    expect(okJson.body.data.openVsResolved).toEqual({ open: 1, resolved: 0 });

    const csvRes = await stakeholder.agent
      .get('/api/v1/stakeholder/analytics')
      .query({ format: 'csv' });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('wardNumber,wardName,category');
    expect(csvRes.text).not.toContain('@example.com');
    expect(csvRes.text).not.toContain('77.641234');
    expect(csvRes.text).not.toContain('passwordHash');
  });

  test('admin can suspend user, suspended user cannot log in, and follow area delivers status notifications', async () => {
    const admin = await createAndLogin({
      name: 'Admin',
      email: 'admin@example.com',
      role: 'authority',
      authorityLevel: 'admin',
    });
    const citizen = await createAndLogin({
      name: 'Follower Citizen',
      email: 'follower@example.com',
      role: 'user',
      areaId: areaA._id,
    });
    const officer = await createAndLogin({
      name: 'Officer A',
      email: 'off@example.com',
      role: 'authority',
      authorityLevel: 'ward_officer',
      scopeAreas: [areaA._id],
    });

    // Follow Area A
    const followRes = await citizen.agent
      .post(`/api/v1/areas/${areaA._id}/follow`)
      .set('X-CSRF-Token', citizen.csrfToken);
    expect(followRes.status).toBe(200);
    expect(followRes.body.data.followedAreas).toContain(String(areaA._id));

    const rep = await Report.create({
      title: 'Ward update notification check',
      description: 'Testing ward follower notification on acknowledge.',
      category: 'ROADS',
      areaId: areaA._id,
    });
    await officer.agent
      .post(`/api/v1/reports/${rep._id}/acknowledge`)
      .set('X-CSRF-Token', officer.csrfToken)
      .send({ reason: 'Acknowledged' });

    const notifs = await citizen.agent.get('/api/v1/notifications');
    expect(notifs.body.data.some((n) => n.type === 'STATUS_CHANGED')).toBe(true);

    // Suspend user via admin endpoint
    const suspendRes = await admin.agent
      .patch(`/api/v1/admin/users/${citizen.user.id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ approvalStatus: 'suspended' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.approvalStatus).toBe('suspended');

    const suspendedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'follower@example.com',
      password: 'StrongPass1!',
    });
    expect(suspendedLogin.status).toBe(403);
    expect(suspendedLogin.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  test('dev simulate-escalation endpoint works in dev/test and is disabled in production', async () => {
    const officer = await createAndLogin({
      name: 'Dev Sim Officer',
      email: 'simoff@example.com',
      role: 'authority',
      authorityLevel: 'ward_officer',
      scopeAreas: [areaA._id],
    });
    const dh = await createAndLogin({
      name: 'Dev Sim DH',
      email: 'simdh@example.com',
      role: 'authority',
      authorityLevel: 'department_head',
      scopeAreas: [areaA._id],
    });

    const rep = await Report.create({
      title: 'Simulate escalation endpoint check',
      description: 'Testing dev-only simulate-escalation endpoint.',
      category: 'ROADS',
      areaId: areaA._id,
    });

    const simRes = await officer.agent
      .post('/api/v1/dev/simulate-escalation')
      .set('X-CSRF-Token', officer.csrfToken)
      .send({ reportId: String(rep._id), advanceHours: 80 });
    expect(simRes.status).toBe(200);
    expect(simRes.body.data.triggered.some((e) => e.level === 'UNACK_72H')).toBe(true);

    const dhNotifs = await dh.agent.get('/api/v1/notifications');
    expect(dhNotifs.body.data.some((n) => n.type === 'ESCALATION')).toBe(true);

    // Disabled in production
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodRes = await officer.agent
        .post('/api/v1/dev/simulate-escalation')
        .set('X-CSRF-Token', officer.csrfToken)
        .send({ reportId: String(rep._id), advanceHours: 80 });
      expect(prodRes.status).toBe(404);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
