/**
 * Bootstraps the initial admin account from environment variables since admins
 * cannot self-register via /auth/signup.
 * Required env: ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD
 */
const bcrypt = require('bcryptjs');
const { env } = require('../src/config/environment');
const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { User } = require('../src/models/User');
const { recordAudit } = require('../src/services/auditService');
const { BCRYPT_COST } = require('../src/services/authService');

async function main() {
  const name = process.env.ADMIN_NAME;
  const email = process.env.ADMIN_EMAIL && process.env.ADMIN_EMAIL.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!name || !email || !password) {
    // eslint-disable-next-line no-console
    console.error('ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD environment variables are required.');
    process.exit(1);
  }

  await connectDatabase(env.MONGODB_URI);

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const existing = await User.findOne({ email });

  let adminUser;
  if (existing) {
    existing.name = name;
    existing.passwordHash = passwordHash;
    existing.role = 'authority';
    existing.authorityLevel = 'admin';
    existing.approvalStatus = 'approved';
    existing.isEmailVerified = true;
    adminUser = await existing.save();
  } else {
    adminUser = await User.create({
      name,
      email,
      passwordHash,
      role: 'authority',
      authorityLevel: 'admin',
      approvalStatus: 'approved',
      isEmailVerified: true,
    });
  }

  await recordAudit({
    actorId: adminUser._id,
    action: 'ADMIN_BOOTSTRAPPED',
    targetType: 'User',
    targetId: adminUser._id,
    after: { role: 'authority', authorityLevel: 'admin' },
  });

  // eslint-disable-next-line no-console
  console.log(`Admin account ready: ${adminUser.email}`);
  await disconnectDatabase();
}

main().catch(async (err) => {
  // eslint-disable-next-line no-console
  console.error('create-admin failed:', err);
  await disconnectDatabase();
  process.exit(1);
});
