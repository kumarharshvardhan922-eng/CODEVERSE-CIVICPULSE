/**
 * End-to-end API smoke script for CivicPulse.
 *
 * Modes:
 *   node scripts/e2e.js          -> expects running stack (or uses API_BASE_URL, default http://127.0.0.1:4000/api/v1)
 *   node scripts/e2e.js --local  -> boots an ephemeral MongoMemoryServer + Express server on port 4199 and runs the full demo loop
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

async function runSmokeAgainst(baseUrl) {
  async function requestApi(method, route, { body, cookies = [], csrfToken } = {}) {
    const headers = {};
    if (cookies.length > 0) headers.Cookie = cookies.join('; ');
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

    let payload = body;
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: payload,
    });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, setCookies };
  }

  function extractCookies(setCookies) {
    return setCookies.map((c) => c.split(';')[0]);
  }

  // 1. Health & Ready
  const health = await requestApi('GET', '/health');
  assert.strictEqual(health.status, 200, 'health should return 200');
  const ready = await requestApi('GET', '/ready');
  assert.strictEqual(ready.status, 200, 'ready should return 200');
  console.log('[E2E] Health & ready OK');

  // 2. Areas
  const areas = await requestApi('GET', '/areas');
  assert.strictEqual(areas.status, 200);
  assert(areas.data.data.length >= 1, 'at least 1 seeded area required');
  const ward1 = areas.data.data[0];

  // 3. Login seeded citizen1, citizen2, officer1
  const loginAs = async (email) => {
    const r = await requestApi('POST', '/auth/login', {
      body: { email, password: 'DemoPass1!' },
    });
    assert.strictEqual(r.status, 200, `login failed for ${email}`);
    return {
      cookies: extractCookies(r.setCookies),
      csrfToken: r.data.data.csrfToken,
    };
  };

  const c1 = await loginAs('citizen1@civicpulse.dev');
  const c2 = await loginAs('citizen2@civicpulse.dev');
  const officer = await loginAs('officer1@civicpulse.dev');

  // 4. Create report
  const created = await requestApi('POST', '/reports', {
    ...c1,
    body: {
      title: 'E2E smoke pothole report',
      description: 'End-to-end smoke check verifying full resolution loop.',
      category: 'ROADS',
      areaId: ward1.id,
    },
  });
  assert.strictEqual(created.status, 201, 'create report should return 201');
  const reportId = created.data.data.id;
  console.log('[E2E] Created report:', reportId);

  // 5. Support & comment & validate
  const sup = await requestApi('POST', `/reports/${reportId}/support`, c2);
  assert.strictEqual(sup.status, 200);
  const val = await requestApi('POST', `/reports/${reportId}/validate`, {
    ...c2,
    body: { kind: 'CONFIRMS_ISSUE' },
  });
  assert.strictEqual(val.status, 200);

  // 6. Officer acknowledges, updates, attaches AFTER PNG, proposes closure
  const ack = await requestApi('POST', `/reports/${reportId}/acknowledge`, {
    ...officer,
    body: { reason: 'E2E acknowledged' },
  });
  assert.strictEqual(ack.status, 200);

  const upd = await requestApi('POST', `/reports/${reportId}/official-update`, {
    ...officer,
    body: { status: 'IN_PROGRESS', note: 'E2E repair crew started' },
  });
  assert.strictEqual(upd.status, 200);

  const sharp = require(path.resolve(__dirname, '../backend/node_modules/sharp'));
  const pngBuf = await sharp({
    create: { width: 32, height: 32, channels: 3, background: { r: 20, g: 160, b: 80 } },
  })
    .png()
    .toBuffer();
  const fd = new FormData();
  fd.append('evidenceType', 'AFTER');
  fd.append('file', new Blob([pngBuf], { type: 'image/png' }), 'e2e-after.png');

  const afterUp = await requestApi('POST', `/reports/${reportId}/evidence`, {
    ...officer,
    body: fd,
  });
  assert.strictEqual(afterUp.status, 201, 'AFTER evidence upload should succeed');

  const resolve = await requestApi('POST', `/reports/${reportId}/resolve`, {
    ...officer,
    body: { completionNote: 'E2E patch completed and verified.' },
  });
  assert.strictEqual(resolve.status, 200);
  assert.strictEqual(resolve.data.data.status, 'PENDING_CONFIRMATION');

  // 7. Citizens confirm -> VERIFIED_RESOLVED
  const conf1 = await requestApi('POST', `/reports/${reportId}/verify-resolution`, {
    ...c1,
    body: { note: 'Looks good' },
  });
  assert.strictEqual(conf1.status, 200);
  const conf2 = await requestApi('POST', `/reports/${reportId}/verify-resolution`, {
    ...c2,
    body: { note: 'Confirmed fixed' },
  });
  assert.strictEqual(conf2.status, 200);
  assert.strictEqual(conf2.data.data.status, 'VERIFIED_RESOLVED');

  // 8. Scorecard reflects resolution
  const sc = await requestApi('GET', `/scorecard?areaId=${ward1.id}`);
  assert.strictEqual(sc.status, 200);
  assert(sc.data.data.countsByStatus.VERIFIED_RESOLVED >= 1);
  console.log('[E2E] Full demo loop PASSED -> VERIFIED_RESOLVED & scorecard updated.');
}

async function main() {
  const isLocal = process.argv.includes('--local');
  if (!isLocal) {
    const baseUrl = process.env.API_BASE_URL || 'http://127.0.0.1:4000/api/v1';
    await runSmokeAgainst(baseUrl);
    return;
  }

  const backendRoot = path.resolve(__dirname, '../backend');
  const uploadDir = path.join(backendRoot, '.cache', 'e2e-uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  process.env.MONGOMS_DOWNLOAD_DIR = path.join(backendRoot, '.cache', 'mongodb-binaries');
  process.env.PORT = '4199';
  process.env.NODE_ENV = 'development';
  process.env.FRONTEND_URL = 'http://localhost:3000';
  process.env.ACCESS_TOKEN_SECRET = 'e2e-access-secret-1234567890';
  process.env.SESSION_SECRET = 'e2e-session-secret-1234567890';
  process.env.UPLOAD_PROVIDER = 'local';
  process.env.UPLOAD_DIRECTORY = uploadDir;
  process.env.MAX_UPLOAD_MB = '5';

  const { MongoMemoryServer } = require(path.join(backendRoot, 'node_modules', 'mongodb-memory-server'));
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();

  const { connectDatabase, disconnectDatabase } = require(path.join(backendRoot, 'src', 'config', 'database'));
  const { createApp } = require(path.join(backendRoot, 'src', 'app'));
  const { seedDemoData } = require(path.join(backendRoot, 'scripts', 'seed'));

  await connectDatabase(process.env.MONGODB_URI);
  await seedDemoData();

  const app = createApp({
    PORT: 4199,
    NODE_ENV: 'development',
    MONGODB_URI: process.env.MONGODB_URI,
    FRONTEND_URL: 'http://localhost:3000',
    ACCESS_TOKEN_SECRET: process.env.ACCESS_TOKEN_SECRET,
    SESSION_SECRET: process.env.SESSION_SECRET,
    UPLOAD_PROVIDER: 'local',
    UPLOAD_DIRECTORY: uploadDir,
    MAX_UPLOAD_MB: 5,
    RANKING_DECAY_EXPONENT: 1.5,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(4199, '127.0.0.1', () => resolve(s));
  });

  try {
    await runSmokeAgainst('http://127.0.0.1:4199/api/v1');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
    await mongo.stop();
    fs.rmSync(uploadDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[E2E] FAILED:', err);
  process.exit(1);
});
