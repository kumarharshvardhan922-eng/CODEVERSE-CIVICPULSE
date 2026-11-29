const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve(__dirname, '../.cache/mongodb-binaries');
process.env.ACCESS_TOKEN_SECRET = 'test-access-token-secret-123456';
process.env.SESSION_SECRET = 'test-session-secret-1234567890';
process.env.AUTH_RATE_LIMIT_MAX = '25';

const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const Area = require('../src/models/Area');
const { Report } = require('../src/models/Report');
const { User } = require('../src/models/User');
const { RoleRequest } = require('../src/models/RoleRequest');
const AuditLog = require('../src/models/AuditLog');
const { authenticate } = require('../src/middleware/auth');
const { requireRole, requireAuthorityLevel, requireScope } = require('../src/middleware/authorize');
const { errorHandler } = require('../src/middleware/errorHandler');

const testConfig = {
  PORT: 4000,
  NODE_ENV: 'test',
  MONGODB_URI: '',
  FRONTEND_URL: 'http://localhost:3000',
  ACCESS_TOKEN_SECRET: process.env.ACCESS_TOKEN_SECRET,
  SESSION_SECRET: process.env.SESSION_SECRET,
  UPLOAD_PROVIDER: 'local',
  UPLOAD_DIRECTORY: './uploads',
  MAX_UPLOAD_MB: 5,
};

describe('Phase 3: Authentication, Roles, Scope, CSRF, and AuditLog', () => {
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
      RoleRequest.init(),
      AuditLog.init(),
    ]);
    app = createApp(testConfig);
  }, 120000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      AuditLog.deleteMany({}),
      RoleRequest.deleteMany({}),
      Report.deleteMany({}),
      User.deleteMany({}),
      Area.deleteMany({}),
    ]).catch(() => {});
    // Note: AuditLog blocks deleteMany via hook; clear collection directly in test setup.
    if (AuditLog.collection) {
      await AuditLog.collection.deleteMany({});
    }
    areaA = await Area.create({ name: 'Indiranagar', city: 'Bengaluru', wardNumber: 1 });
    areaB = await Area.create({ name: 'Koramangala', city: 'Bengaluru', wardNumber: 2 });
  });

  async function createAdminAgent() {
    const hash = await bcrypt.hash('AdminPassword1!', 12);
    await User.create({
      name: 'System Admin',
      email: 'admin@civicpulse.local',
      passwordHash: hash,
      role: 'authority',
      authorityLevel: 'admin',
      approvalStatus: 'approved',
      isEmailVerified: true,
    });
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/v1/auth/login').send({
      email: 'admin@civicpulse.local',
      password: 'AdminPassword1!',
    });
    return { agent, csrfToken: loginRes.body.data.csrfToken, user: loginRes.body.data.user };
  }

  test('signup always yields role=user even when body attempts privilege escalation, and passwordHash never leaks', async () => {
    const res = await request(app).post('/api/v1/auth/signup').send({
      name: 'Privilege Attempt',
      email: 'USER@Example.com',
      phone: '+91-9999999999',
      password: 'StrongPassword1!',
      role: 'authority',
      authorityLevel: 'admin',
      approvalStatus: 'approved',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('user');
    expect(res.body.data.user.authorityLevel).toBeNull();
    expect(res.body.data.user.email).toBe('user@example.com');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  test('login works, wrong password fails with generic message, and repeated failures lock account', async () => {
    await request(app).post('/api/v1/auth/signup').send({
      name: 'Citizen Login',
      email: 'login@example.com',
      password: 'StrongPassword1!',
    });

    const wrongPass = await request(app).post('/api/v1/auth/login').send({
      email: 'login@example.com',
      password: 'WrongPassword1!',
    });
    const unknownEmail = await request(app).post('/api/v1/auth/login').send({
      email: 'missing@example.com',
      password: 'WrongPassword1!',
    });
    expect(wrongPass.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPass.body.error.message).toBe(unknownEmail.body.error.message);
    expect(wrongPass.body.error.message).toBe('Invalid email or password');

    const okLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'login@example.com',
      password: 'StrongPassword1!',
    });
    expect(okLogin.status).toBe(200);
    expect(okLogin.headers['set-cookie'].join(';')).toContain('HttpOnly');
    expect(JSON.stringify(okLogin.body)).not.toContain('passwordHash');

    // Trigger lockout after 5 failed attempts
    let lockStatus = 401;
    for (let i = 0; i < 6; i += 1) {
      const r = await request(app).post('/api/v1/auth/login').send({
        email: 'login@example.com',
        password: 'WrongPassword1!',
      });
      lockStatus = r.status;
      if (lockStatus === 423) break;
    }
    expect(lockStatus).toBe(423);
  });

  test('protected routes return 401 without cookie and missing CSRF token is rejected on POST', async () => {
    const noAuthMe = await request(app).get('/api/v1/auth/me');
    expect(noAuthMe.status).toBe(401);

    const noAuthReport = await request(app).post('/api/v1/reports').send({
      title: 'Unauthenticated report',
      description: 'Should be rejected with 401.',
      category: 'ROADS',
      areaId: String(areaA._id),
    });
    expect(noAuthReport.status).toBe(401);

    const agent = request.agent(app);
    await agent.post('/api/v1/auth/signup').send({
      name: 'CSRF Tester',
      email: 'csrf@example.com',
      password: 'StrongPassword1!',
    });

    const missingCsrf = await agent.post('/api/v1/reports').send({
      title: 'Missing CSRF header test',
      description: 'Must be rejected with 403 when X-CSRF-Token is missing.',
      category: 'ROADS',
      areaId: String(areaA._id),
    });
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe('CSRF_TOKEN_MISSING');
  });

  test('user calling moderator or admin routes gets 403', async () => {
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/signup').send({
      name: 'Regular Citizen',
      email: 'regular@example.com',
      password: 'StrongPassword1!',
    });

    const modRes = await agent.get('/api/v1/moderation/queue');
    expect(modRes.status).toBe(403);

    const adminRes = await agent.get('/api/v1/admin/role-requests');
    expect(adminRes.status).toBe(403);
  });

  test('role request then admin approval updates role, scope, and writes an AuditLog entry', async () => {
    const citizen = request.agent(app);
    const signupRes = await citizen.post('/api/v1/auth/signup').send({
      name: 'Ward Officer Applicant',
      email: 'officer@example.com',
      password: 'StrongPassword1!',
    });
    const citizenCsrf = signupRes.body.data.csrfToken;
    const citizenId = signupRes.body.data.user.id;

    const reqRes = await citizen
      .post('/api/v1/auth/request-role')
      .set('X-CSRF-Token', citizenCsrf)
      .send({
        requestedRole: 'authority',
        authorityLevel: 'ward_officer',
        areaIds: [String(areaA._id)],
        departments: ['ROADS'],
        evidenceNote: 'Municipal ward appointment order #42.',
      });
    expect(reqRes.status).toBe(201);
    const roleRequestId = reqRes.body.data.id;

    const admin = await createAdminAgent();
    const listRes = await admin.agent.get('/api/v1/admin/role-requests');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);

    const approveRes = await admin.agent
      .post(`/api/v1/admin/role-requests/${roleRequestId}/approve`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        scope: { areaIds: [String(areaA._id)], departments: ['ROADS'] },
        reviewNote: 'Verified appointment letter.',
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('approved');

    const updatedUser = await User.findById(citizenId).lean();
    expect(updatedUser.role).toBe('authority');
    expect(updatedUser.authorityLevel).toBe('ward_officer');
    expect(updatedUser.scope.areaIds.map(String)).toEqual([String(areaA._id)]);

    const auditEntry = await AuditLog.findOne({
      action: 'ROLE_REQUEST_APPROVED',
      targetId: citizenId,
    }).lean();
    expect(auditEntry).toBeTruthy();
    expect(auditEntry.before.role).toBe('user');
    expect(auditEntry.after.role).toBe('authority');
    expect(auditEntry.after.authorityLevel).toBe('ward_officer');
  });

  test('ward officer of area A cannot act on an area B report (403)', async () => {
    const hash = await bcrypt.hash('OfficerPass1!', 12);
    await User.create({
      name: 'Area A Officer',
      email: 'officera@example.com',
      passwordHash: hash,
      role: 'authority',
      authorityLevel: 'ward_officer',
      scope: { areaIds: [areaA._id], departments: [] },
      approvalStatus: 'approved',
    });

    const reportB = await Report.create({
      title: 'Issue in Area B',
      description: 'This report belongs to Area B only.',
      category: 'WATER',
      areaId: areaB._id,
    });

    // Mount a scoped endpoint with the production middleware to verify requireScope directly
    const scopedApp = express();
    scopedApp.use(cookieParser());
    scopedApp.post(
      '/scoped/:id',
      authenticate,
      requireRole('authority'),
      requireAuthorityLevel('ward_officer', 'department_head', 'commissioner'),
      requireScope(async (req) => {
        const rep = await Report.findById(req.params.id).lean();
        return { areaId: rep.areaId, department: rep.category };
      }),
      (_req, res) => res.status(200).json({ ok: true })
    );
    scopedApp.use(errorHandler);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'officera@example.com',
      password: 'OfficerPass1!',
    });
    const cookie = loginRes.headers['set-cookie'];

    const res = await request(scopedApp)
      .post(`/scoped/${reportB._id}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(403);
  });

  test('public report responses expose displayName only, never email or phone', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/api/v1/auth/signup').send({
      name: 'Public Reporter',
      email: 'private.email@example.com',
      phone: '+91-9876543210',
      password: 'StrongPassword1!',
    });

    const created = await agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', signup.body.data.csrfToken)
      .send({
        title: 'Privacy check report',
        description: 'Ensuring reporter email and phone never leak publicly.',
        category: 'ROADS',
        areaId: String(areaA._id),
      });

    expect(created.status).toBe(201);
    const serialized = JSON.stringify(created.body);
    expect(serialized).toContain('Public Reporter');
    expect(serialized).not.toContain('private.email@example.com');
    expect(serialized).not.toContain('9876543210');
    expect(serialized).not.toContain('passwordHash');
  });

  test('auth login rate limiting returns 429 and AuditLog cannot be mutated or deleted', async () => {
    let status = 401;
    for (let i = 0; i < 30; i += 1) {
      const r = await request(app).post('/api/v1/auth/login').send({
        email: 'ratelimit@example.com',
        password: 'WrongPassword1!',
      });
      status = r.status;
      if (status === 429) break;
    }
    expect(status).toBe(429);

    const log = await AuditLog.create({
      action: 'TEST_ENTRY',
      targetType: 'Report',
      targetId: '123',
    });

    await expect(
      AuditLog.updateOne({ _id: log._id }, { $set: { action: 'TAMPERED' } })
    ).rejects.toThrow(/append-only/i);
    await expect(AuditLog.deleteOne({ _id: log._id })).rejects.toThrow(/append-only/i);

    const noAuditRoute = await request(app).patch(`/api/v1/audit-logs/${log._id}`);
    expect(noAuditRoute.status).toBe(404);
  });
});
