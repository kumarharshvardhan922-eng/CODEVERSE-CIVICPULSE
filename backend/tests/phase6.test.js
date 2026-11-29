const path = require('path');
const fs = require('fs');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const sharp = require('sharp');
const exifr = require('exifr');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve(__dirname, '../.cache/mongodb-binaries');

const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const Area = require('../src/models/Area');
const { Report } = require('../src/models/Report');
const { User } = require('../src/models/User');
const { Evidence } = require('../src/models/Evidence');
const AuditLog = require('../src/models/AuditLog');
const { LocalStorage, CloudStorageStub } = require('../src/services/storage');

const testUploadDir = path.resolve(__dirname, '../.cache/test-uploads-phase6');

const testConfig = {
  PORT: 4000,
  NODE_ENV: 'test',
  FRONTEND_URL: 'http://localhost:3000',
  ACCESS_TOKEN_SECRET: 'test-access-token-secret-123456',
  SESSION_SECRET: 'test-session-secret-1234567890',
  UPLOAD_PROVIDER: 'local',
  UPLOAD_DIRECTORY: testUploadDir,
  MAX_UPLOAD_MB: 1,
};

async function makeJpegWithExif() {
  // Create a textured image so dHash is non-trivial, with EXIF + GPS metadata
  const width = 64;
  const height = 64;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3;
      raw[idx] = (x * 4) % 255;
      raw[idx + 1] = (y * 4) % 255;
      raw[idx + 2] = ((x + y) * 2) % 255;
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 90 })
    .withExif({
      IFD0: { Make: 'CivicTestCam', Model: 'Model-X' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '12/1 58/1 42/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '77/1 38/1 28/1',
      },
    })
    .toBuffer();
}

describe('Phase 6: Secure Evidence Upload, Metadata Stripping & Storage', () => {
  let mongoServer;
  let app;
  let areaA;
  let citizen;
  let otherCitizen;
  let officer;
  let moderator;
  let stakeholder;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    testConfig.MONGODB_URI = mongoServer.getUri();
    await connectDatabase(testConfig.MONGODB_URI);
    await Promise.all([
      Area.init(),
      Report.init(),
      User.init(),
      Evidence.init(),
    ]);
    app = createApp(testConfig);
  }, 120000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
    fs.rmSync(testUploadDir, { recursive: true, force: true });
  });

  async function createAndLogin({
    name,
    email,
    role = 'user',
    authorityLevel = null,
    areaId = null,
    scopeAreas = [],
  }) {
    const hash = await bcrypt.hash('StrongPass1!', 12);
    await User.create({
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
    const res = await agent.post('/api/v1/auth/login').send({
      email,
      password: 'StrongPass1!',
    });
    return {
      agent,
      csrfToken: res.body.data.csrfToken,
      user: res.body.data.user,
    };
  }

  beforeEach(async () => {
    fs.rmSync(testUploadDir, { recursive: true, force: true });
    await Promise.all([
      Evidence.deleteMany({}),
      Report.deleteMany({}),
      Area.deleteMany({}),
      User.deleteMany({}),
    ]);
    if (AuditLog.collection) await AuditLog.collection.deleteMany({});

    areaA = await Area.create({ name: 'Indiranagar', city: 'Bengaluru', wardNumber: 1 });
    citizen = await createAndLogin({
      name: 'Reporter Citizen',
      email: 'reporter@example.com',
      areaId: areaA._id,
    });
    otherCitizen = await createAndLogin({
      name: 'Other Citizen',
      email: 'other@example.com',
      areaId: areaA._id,
    });
    officer = await createAndLogin({
      name: 'Ward Officer',
      email: 'officer@example.com',
      role: 'authority',
      authorityLevel: 'ward_officer',
      scopeAreas: [areaA._id],
    });
    moderator = await createAndLogin({
      name: 'Moderator',
      email: 'mod@example.com',
      role: 'authority',
      authorityLevel: 'moderator',
    });
    stakeholder = await createAndLogin({
      name: 'NGO Partner',
      email: 'ngo@example.com',
      role: 'stakeholder',
      areaId: areaA._id,
    });
  });

  test('real JPEG uploads, EXIF/GPS is stripped from public copy, original is private, and soft delete hides while retaining files', async () => {
    const jpegWithExif = await makeJpegWithExif();
    const beforeExif = await exifr.parse(jpegWithExif);
    expect(beforeExif.Make).toBe('CivicTestCam');
    expect(beforeExif.latitude).toBeDefined();
    expect(beforeExif.longitude).toBeDefined();

    const repRes = await citizen.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', citizen.csrfToken)
      .send({
        title: 'Water logging with photo evidence',
        description: 'Testing real JPEG EXIF GPS stripping and storage.',
        category: 'SANITATION',
        areaId: String(areaA._id),
      });
    const reportId = repRes.body.data.id;

    const upRes = await citizen.agent
      .post(`/api/v1/reports/${reportId}/evidence`)
      .set('X-CSRF-Token', citizen.csrfToken)
      .field('evidenceType', 'BEFORE')
      .attach('file', jpegWithExif, 'pothole-photo.jpg');

    expect(upRes.status).toBe(201);
    const ev = upRes.body.data;
    expect(ev.checks.validType).toBe(true);
    expect(ev.checks.sizeOk).toBe(true);
    expect(ev.checks.metadataStripped).toBe(true);
    expect(ev.checks.duplicateOfEvidenceId).toBeNull();
    // Storage name is randomized (not original filename)
    expect(ev.publicUrl).not.toContain('pothole-photo');

    // Public image is served with nosniff and has zero EXIF/GPS
    const pubRes = await request(app).get(ev.publicUrl);
    expect(pubRes.status).toBe(200);
    expect(pubRes.headers['x-content-type-options']).toBe('nosniff');
    expect(pubRes.headers['content-type']).toBe('image/jpeg');
    const afterExif = await exifr.parse(pubRes.body);
    expect(afterExif).toBeUndefined();

    // Credibility E now reflects the 4/4 passed checks (E = 1.0 instead of 0.5 placeholder)
    const updatedReport = await Report.findById(reportId).lean();
    expect(updatedReport.credibility.score).toBeGreaterThan(0.2);

    // Original is private: unauthenticated -> 401, unrelated citizen -> 403, uploader/officer/mod -> 200
    const unauthOrig = await request(app).get(`/api/v1/evidence/${ev.id}/original`);
    expect(unauthOrig.status).toBe(401);
    const otherOrig = await otherCitizen.agent.get(`/api/v1/evidence/${ev.id}/original`);
    expect(otherOrig.status).toBe(403);
    const modOrig = await moderator.agent.get(`/api/v1/evidence/${ev.id}/original`);
    expect(modOrig.status).toBe(200);
    const origExif = await exifr.parse(modOrig.body);
    expect(origExif.Make).toBe('CivicTestCam');

    // Soft delete hides from public listing & serving while retaining DB record + files
    const delRes = await citizen.agent
      .delete(`/api/v1/evidence/${ev.id}`)
      .set('X-CSRF-Token', citizen.csrfToken);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.isDeleted).toBe(true);

    const pubAfterDel = await request(app).get(ev.publicUrl);
    expect(pubAfterDel.status).toBe(404);
    const dbEv = await Evidence.findById(ev.id).lean();
    expect(dbEv.isDeleted).toBe(true);
    expect(fs.existsSync(path.join(testUploadDir, dbEv.storageKey))).toBe(true);
  });

  test('rejects renamed .exe, PHP/HTML masquerading as .jpg, oversized files, and path traversal attempts', async () => {
    const repRes = await citizen.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', citizen.csrfToken)
      .send({
        title: 'Security upload filter test',
        description: 'Testing magic byte checks and path traversal protections.',
        category: 'ROADS',
        areaId: String(areaA._id),
      });
    const reportId = repRes.body.data.id;

    // 1. .exe renamed to .jpg
    const exeBuf = Buffer.from('MZ\x90\x00\x03\x00\x00\x00FAKE_PE_HEADER_CONTENT');
    const exeRes = await citizen.agent
      .post(`/api/v1/reports/${reportId}/evidence`)
      .set('X-CSRF-Token', citizen.csrfToken)
      .attach('file', exeBuf, 'malware.jpg');
    expect(exeRes.status).toBe(400);
    expect(exeRes.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // 2. PHP/HTML file with .jpg extension
    const phpBuf = Buffer.from('<?php system($_GET["cmd"]); ?><html><script>alert(1)</script></html>');
    const phpRes = await citizen.agent
      .post(`/api/v1/reports/${reportId}/evidence`)
      .set('X-CSRF-Token', citizen.csrfToken)
      .attach('file', phpBuf, 'shell.jpg');
    expect(phpRes.status).toBe(400);
    expect(phpRes.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // 3. Oversized file (> MAX_UPLOAD_MB = 1 MB)
    const bigBuf = Buffer.alloc(1.2 * 1024 * 1024, 0xff);
    const bigRes = await citizen.agent
      .post(`/api/v1/reports/${reportId}/evidence`)
      .set('X-CSRF-Token', citizen.csrfToken)
      .attach('file', bigBuf, 'huge.jpg');
    expect(bigRes.status).toBe(400);
    expect(bigRes.body.error.code).toBe('FILE_TOO_LARGE');

    // 4. Path traversal in public route and LocalStorage
    const travRes = await request(app).get('/api/v1/evidence/public/..%2F..%2Fpackage.json');
    expect(travRes.status).toBe(400);
    const localStorage = new LocalStorage(testUploadDir);
    expect(() => localStorage.resolveSafePath('../../etc/passwd')).toThrow();

    // 5. Cloud storage stub throws "not configured"
    const s3Stub = new CloudStorageStub('s3');
    await expect(s3Stub.put('k', Buffer.from('x'))).rejects.toThrow(/not configured/i);
  });

  test('recycled photo across reports is flagged, citizens cannot upload AFTER evidence, and resolve without AFTER evidence is rejected', async () => {
    const imgBuf = await makeJpegWithExif();

    const r1 = await citizen.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', citizen.csrfToken)
      .send({
        title: 'First report with original photo',
        description: 'Uploading original photo to first report.',
        category: 'WATER',
        areaId: String(areaA._id),
      });
    const r2 = await otherCitizen.agent
      .post('/api/v1/reports')
      .set('X-CSRF-Token', otherCitizen.csrfToken)
      .send({
        title: 'Second report recycling photo',
        description: 'Uploading the exact same photo to another report.',
        category: 'WATER',
        areaId: String(areaA._id),
      });

    const up1 = await citizen.agent
      .post(`/api/v1/reports/${r1.body.data.id}/evidence`)
      .set('X-CSRF-Token', citizen.csrfToken)
      .field('evidenceType', 'BEFORE')
      .attach('file', imgBuf, 'orig.jpg');
    expect(up1.status).toBe(201);
    expect(up1.body.data.checks.duplicateOfEvidenceId).toBeNull();

    const up2 = await otherCitizen.agent
      .post(`/api/v1/reports/${r2.body.data.id}/evidence`)
      .set('X-CSRF-Token', otherCitizen.csrfToken)
      .field('evidenceType', 'BEFORE')
      .attach('file', imgBuf, 'recycled.jpg');
    expect(up2.status).toBe(201);
    expect(up2.body.data.checks.duplicateOfEvidenceId).toBe(up1.body.data.id);

    // Credibility E reflects duplicate penalty (3/4 = 0.75 vs 4/4 = 1.0)
    const rep1Db = await Report.findById(r1.body.data.id).lean();
    const rep2Db = await Report.findById(r2.body.data.id).lean();
    expect(rep2Db.credibility.score).toBeLessThan(rep1Db.credibility.score);

    // Citizens cannot upload AFTER evidence; stakeholders can upload OTHER only
    const citizenAfter = await citizen.agent
      .post(`/api/v1/reports/${r1.body.data.id}/evidence`)
      .set('X-CSRF-Token', citizen.csrfToken)
      .field('evidenceType', 'AFTER')
      .attach('file', imgBuf, 'after.jpg');
    expect(citizenAfter.status).toBe(403);

    const stakeBefore = await stakeholder.agent
      .post(`/api/v1/reports/${r1.body.data.id}/evidence`)
      .set('X-CSRF-Token', stakeholder.csrfToken)
      .field('evidenceType', 'BEFORE')
      .attach('file', imgBuf, 'stake.jpg');
    expect(stakeBefore.status).toBe(403);

    const stakeOther = await stakeholder.agent
      .post(`/api/v1/reports/${r1.body.data.id}/evidence`)
      .set('X-CSRF-Token', stakeholder.csrfToken)
      .field('evidenceType', 'OTHER')
      .attach('file', imgBuf, 'stake-other.jpg');
    expect(stakeOther.status).toBe(201);

    // Proposing resolution without AFTER evidence fails
    await officer.agent
      .post(`/api/v1/reports/${r1.body.data.id}/acknowledge`)
      .set('X-CSRF-Token', officer.csrfToken)
      .send({ reason: 'Ack' });
    await officer.agent
      .post(`/api/v1/reports/${r1.body.data.id}/official-update`)
      .set('X-CSRF-Token', officer.csrfToken)
      .send({ note: 'Fixing pipe' });

    const noAfterResolve = await officer.agent
      .post(`/api/v1/reports/${r1.body.data.id}/resolve`)
      .set('X-CSRF-Token', officer.csrfToken)
      .send({ completionNote: 'Trying to resolve without after evidence.' });
    expect(noAfterResolve.status).toBe(400);
    expect(noAfterResolve.body.error.code).toBe('AFTER_EVIDENCE_REQUIRED');
  });
});
