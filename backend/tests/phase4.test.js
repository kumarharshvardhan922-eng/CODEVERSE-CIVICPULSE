const path = require('path');
const fs = require('fs');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const sharp = require('sharp');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve(__dirname, '../.cache/mongodb-binaries');

const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const Area = require('../src/models/Area');
const { Report, REPORT_STATUSES } = require('../src/models/Report');
const { User } = require('../src/models/User');
const { StatusHistory } = require('../src/models/StatusHistory');
const { ResolutionVote } = require('../src/models/ResolutionVote');
const { Evidence } = require('../src/models/Evidence');
const AuditLog = require('../src/models/AuditLog');
const workflowService = require('../src/services/workflowService');

const testUploadDir = path.resolve(__dirname, '../.cache/test-uploads-phase4');

const testConfig = {
  PORT: 4000,
  NODE_ENV: 'test',
  FRONTEND_URL: 'http://localhost:3000',
  ACCESS_TOKEN_SECRET: 'test-access-token-secret-123456',
  SESSION_SECRET: 'test-session-secret-1234567890',
  UPLOAD_PROVIDER: 'local',
  UPLOAD_DIRECTORY: testUploadDir,
  MAX_UPLOAD_MB: 5,
};

describe('Phase 4: Status Workflow State Machine, History & Resolution Verification', () => {
  let mongoServer;
  let app;
  let areaA;
  let areaB;
  let officerA;
  let officerB;
  let moderator;
  let citizen1;
  let citizen2;
  let stakeholder;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    testConfig.MONGODB_URI = mongoServer.getUri();
    await connectDatabase(testConfig.MONGODB_URI);
    await Promise.all([
      Area.init(),
      Report.init(),
      User.init(),
      StatusHistory.init(),
      ResolutionVote.init(),
    ]);
    app = createApp(testConfig);
  }, 120000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
    fs.rmSync(testUploadDir, { recursive: true, force: true });
  });

  async function attachAfterEvidence(officer, reportId) {
    const imgBuf = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 20, g: 160, b: 80 } },
    })
      .png()
      .toBuffer();
    const res = await officer.agent
      .post(`/api/v1/reports/${reportId}/evidence`)
      .set('X-CSRF-Token', officer.csrfToken)
      .field('evidenceType', 'AFTER')
      .attach('file', imgBuf, 'after-fix.png');
    expect(res.status).toBe(201);
  }

  async function createAndLogin({
    name,
    email,
    role = 'user',
    authorityLevel = null,
    areaId = null,
    scopeAreas = [],
  }) {
    const hash = await bcrypt.hash('StrongPass1!', 12);
    const userDoc = await User.create({
      name,
      email,
      passwordHash: hash,
      role,
      authorityLevel,
      areaId,
      scope: { areaIds: scopeAreas, departments: [] },
      approvalStatus: 'approved',
      isEmailVerified: true,
    });
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/v1/auth/login').send({
      email,
      password: 'StrongPass1!',
    });
    return {
      agent,
      csrfToken: loginRes.body.data.csrfToken,
      user: { ...loginRes.body.data.user, _id: userDoc._id },
    };
  }

  beforeEach(async () => {
    await Promise.all([
      Evidence.deleteMany({}),
      Report.deleteMany({}),
      Area.deleteMany({}),
      User.deleteMany({}),
      ResolutionVote.deleteMany({}),
    ]);
    if (StatusHistory.collection) await StatusHistory.collection.deleteMany({});
    if (AuditLog.collection) await AuditLog.collection.deleteMany({});

    areaA = await Area.create({ name: 'Indiranagar', city: 'Bengaluru', wardNumber: 1 });
    areaB = await Area.create({ name: 'Koramangala', city: 'Bengaluru', wardNumber: 2 });

    officerA = await createAndLogin({
      name: 'Officer A',
      email: 'officera@example.com',
      role: 'authority',
      authorityLevel: 'ward_officer',
      scopeAreas: [areaA._id],
    });
    officerB = await createAndLogin({
      name: 'Officer B',
      email: 'officerb@example.com',
      role: 'authority',
      authorityLevel: 'ward_officer',
      scopeAreas: [areaB._id],
    });
    moderator = await createAndLogin({
      name: 'Moderator',
      email: 'mod@example.com',
      role: 'authority',
      authorityLevel: 'moderator',
    });
    citizen1 = await createAndLogin({
      name: 'Citizen One',
      email: 'c1@example.com',
      role: 'user',
      areaId: areaA._id,
    });
    citizen2 = await createAndLogin({
      name: 'Citizen Two',
      email: 'c2@example.com',
      role: 'user',
      areaId: areaA._id,
    });
    stakeholder = await createAndLogin({
      name: 'Local NGO',
      email: 'ngo@example.com',
      role: 'stakeholder',
      areaId: areaA._id,
    });
  });

  test('table-driven transition check: every allowed transition succeeds for right actor and >=10 invalid transitions are rejected', () => {
    const table = workflowService.getTransitionTable();
    const dummyReport = {
      _id: '507f1f77bcf86cd799439011',
      areaId: areaA._id,
      category: 'ROADS',
      createdBy: citizen1.user.id,
      resolution: { proposedBy: officerA.user.id },
    };

    const actorMap = {
      system: { kind: 'system' },
      authority_in_scope: { kind: 'user', user: officerA.user },
      moderator: { kind: 'user', user: moderator.user },
      eligible_citizen: { kind: 'user', user: citizen1.user },
    };

    // Every allowed entry in TRANSITION_TABLE must pass assertValidTransition
    for (const [fromStatus, targets] of Object.entries(table)) {
      for (const [toStatus, actors] of Object.entries(targets)) {
        for (const actorKey of actors) {
          expect(() =>
            workflowService.assertValidTransition(
              fromStatus,
              toStatus,
              actorMap[actorKey],
              dummyReport
            )
          ).not.toThrow();
        }
      }
    }

    // Build all disallowed (from, to) pairs from TRANSITION_TABLE (well over 10 cases)
    const invalidPairs = [];
    for (const fromStatus of REPORT_STATUSES) {
      for (const toStatus of REPORT_STATUSES) {
        if (!table[fromStatus] || !table[fromStatus][toStatus]) {
          invalidPairs.push([fromStatus, toStatus]);
        }
      }
    }
    expect(invalidPairs.length).toBeGreaterThanOrEqual(10);

    for (const [fromStatus, toStatus] of invalidPairs) {
      expect(() =>
        workflowService.assertValidTransition(
          fromStatus,
          toStatus,
          actorMap.authority_in_scope,
          dummyReport
        )
      ).toThrow();
    }
  });

  test('full happy path: acknowledge -> in-progress -> propose resolve -> two citizen confirmations -> VERIFIED_RESOLVED + StatusHistory count matches', async () => {
    const createRes = await citizen1.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', citizen1.csrfToken)
      .send({
        title: 'Broken road drain cover',
        description: 'Open drain cover near the bus bay needs replacement.',
        category: 'ROADS',
        areaId: String(areaA._id),
      });
    const reportId = createRes.body.data.id;

    // Out-of-scope authority is rejected (403)
    const badAck = await officerB.agent
      .post(`/api/v1/reports/${reportId}/acknowledge`)
      .set('X-CSRF-Token', officerB.csrfToken)
      .send({ reason: 'Out of scope attempt' });
    expect(badAck.status).toBe(403);

    const ack = await officerA.agent
      .post(`/api/v1/reports/${reportId}/acknowledge`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ reason: 'Assigned to Ward 1 engineering crew' });
    expect(ack.status).toBe(200);
    expect(ack.body.data.status).toBe('ACKNOWLEDGED');

    const upd = await officerA.agent
      .post(`/api/v1/reports/${reportId}/official-update`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ status: 'IN_PROGRESS', note: 'Concrete slab casting underway' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.status).toBe('IN_PROGRESS');

    await attachAfterEvidence(officerA, reportId);
    const prop = await officerA.agent
      .post(`/api/v1/reports/${reportId}/resolve`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ completionNote: 'New heavy-duty slab installed and cured.' });
    expect(prop.status).toBe(200);
    expect(prop.body.data.status).toBe('PENDING_CONFIRMATION');

    // Proposer cannot confirm their own closure
    const selfConfirm = await officerA.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ note: 'Self confirm attempt' });
    expect(selfConfirm.status).toBe(403);

    // Stakeholder cannot confirm
    const stakeConfirm = await stakeholder.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', stakeholder.csrfToken)
      .send({ note: 'Stakeholder confirm attempt' });
    expect(stakeConfirm.status).toBe(403);

    // Double confirmation by citizen1 counts once -> stays PENDING_CONFIRMATION
    const c1a = await citizen1.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', citizen1.csrfToken)
      .send({ note: 'Looks repaired' });
    expect(c1a.status).toBe(200);
    expect(c1a.body.data.status).toBe('PENDING_CONFIRMATION');
    expect(c1a.body.data.resolution.confidence).toBe(0.5);

    const c1b = await citizen1.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', citizen1.csrfToken)
      .send({ note: 'Duplicate click' });
    expect(c1b.status).toBe(200);
    expect(c1b.body.data.status).toBe('PENDING_CONFIRMATION');
    expect(c1b.body.data.resolution.verifiedBy).toHaveLength(1);

    // Engagement never changes resolution.confidence
    await citizen2.agent
      .post(`/api/v1/reports/${reportId}/support`)
      .set('X-CSRF-Token', citizen2.csrfToken);
    const afterSupport = await request(app).get(`/api/v1/reports/${reportId}`);
    expect(afterSupport.body.data.resolution.confidence).toBe(0.5);

    // Second distinct eligible citizen confirms -> VERIFIED_RESOLVED (COMMUNITY_VERIFIED)
    const c2 = await citizen2.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', citizen2.csrfToken)
      .send({ note: 'Confirmed slab is fixed' });
    expect(c2.status).toBe(200);
    expect(c2.body.data.status).toBe('VERIFIED_RESOLVED');
    expect(c2.body.data.resolution.mode).toBe('COMMUNITY_VERIFIED');
    expect(c2.body.data.resolution.confidence).toBe(1);

    // StatusHistory count equals the 4 transitions (ACK, IN_PROG, PENDING_CONF, VERIFIED_RESOLVED)
    const historyRes = await request(app).get(`/api/v1/reports/${reportId}/history`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data).toHaveLength(4);
    expect(historyRes.body.data.map((h) => h.status)).toEqual([
      'ACKNOWLEDGED',
      'IN_PROGRESS',
      'PENDING_CONFIRMATION',
      'VERIFIED_RESOLVED',
    ]);
    // Public history exposes no email or private fields
    expect(JSON.stringify(historyRes.body)).not.toContain('@example.com');
  });

  test('dispute blocks resolution and reopen preserves previous resolution history', async () => {
    const createRes = await citizen1.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', citizen1.csrfToken)
      .send({
        title: 'Streetlight flicker dispute test',
        description: 'Testing dispute and reopen history preservation.',
        category: 'ELECTRICITY',
        areaId: String(areaA._id),
      });
    const reportId = createRes.body.data.id;

    await officerA.agent
      .post(`/api/v1/reports/${reportId}/acknowledge`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ reason: 'Ack' });
    await officerA.agent
      .post(`/api/v1/reports/${reportId}/official-update`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ note: 'Crew dispatched' });
    await attachAfterEvidence(officerA, reportId);
    await officerA.agent
      .post(`/api/v1/reports/${reportId}/resolve`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ completionNote: 'Replaced bulb and ballast.' });

    // Dispute blocks verification
    const disp = await citizen1.agent
      .post(`/api/v1/reports/${reportId}/dispute`)
      .set('X-CSRF-Token', citizen1.csrfToken)
      .send({ reason: 'Light turned off again after 10 minutes' });
    expect(disp.status).toBe(200);
    expect(disp.body.data.status).toBe('DISPUTED');
    expect(disp.body.data.resolution.confidence).toBe(0);

    const blockedVerify = await citizen2.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', citizen2.csrfToken)
      .send({ note: 'Try verify while disputed' });
    expect(blockedVerify.status).toBe(400);

    // Authority resumes work and resolves; both citizens verify
    await officerA.agent
      .post(`/api/v1/reports/${reportId}/official-update`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ status: 'IN_PROGRESS', note: 'Replacing faulty timer relay' });
    await officerA.agent
      .post(`/api/v1/reports/${reportId}/resolve`)
      .set('X-CSRF-Token', officerA.csrfToken)
      .send({ completionNote: 'Relay replaced and tested overnight.' });
    await citizen1.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', citizen1.csrfToken)
      .send({});
    const verified = await citizen2.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', citizen2.csrfToken)
      .send({});
    expect(verified.body.data.status).toBe('VERIFIED_RESOLVED');

    // Reopen preserves previous attempt history
    const reopened = await citizen1.agent
      .post(`/api/v1/reports/${reportId}/reopen`)
      .set('X-CSRF-Token', citizen1.csrfToken)
      .send({ reason: 'Timer failed again after rain' });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.status).toBe('REOPENED');
    expect(reopened.body.data.resolution.previousAttemptsCount).toBe(1);

    const dbReport = await Report.findById(reportId).lean();
    expect(dbReport.resolution.previousAttempts).toHaveLength(1);
    expect(dbReport.resolution.previousAttempts[0].mode).toBe('COMMUNITY_VERIFIED');
  });

  test('SINGLE_CONFIRMED path works when area has fewer than 2 eligible citizen users', async () => {
    // Only 1 citizen user in areaB
    const soloCitizen = await createAndLogin({
      name: 'Solo Resident',
      email: 'solo@example.com',
      role: 'user',
      areaId: areaB._id,
    });

    const createRes = await soloCitizen.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', soloCitizen.csrfToken)
      .send({
        title: 'Low population area water leak',
        description: 'Testing SINGLE_CONFIRMED path for sparse ward.',
        category: 'WATER',
        areaId: String(areaB._id),
      });
    const reportId = createRes.body.data.id;

    await officerB.agent
      .post(`/api/v1/reports/${reportId}/acknowledge`)
      .set('X-CSRF-Token', officerB.csrfToken)
      .send({ reason: 'Ack' });
    await officerB.agent
      .post(`/api/v1/reports/${reportId}/official-update`)
      .set('X-CSRF-Token', officerB.csrfToken)
      .send({ note: 'Repair started' });
    await attachAfterEvidence(officerB, reportId);
    await officerB.agent
      .post(`/api/v1/reports/${reportId}/resolve`)
      .set('X-CSRF-Token', officerB.csrfToken)
      .send({ completionNote: 'Valve gasket replaced cleanly.' });

    const confirmRes = await soloCitizen.agent
      .post(`/api/v1/reports/${reportId}/verify-resolution`)
      .set('X-CSRF-Token', soloCitizen.csrfToken)
      .send({ note: 'Confirmed fixed' });

    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.status).toBe('VERIFIED_RESOLVED');
    expect(confirmRes.body.data.resolution.mode).toBe('SINGLE_CONFIRMED');
  });
});
