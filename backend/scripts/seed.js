/**
 * Development-only demo seed script (NEVER runs automatically in production).
 * Populates 3 wards, users of all 7 roles/sub-roles, and 20 realistic reports
 * across lifecycle states, then prints the demo login table.
 */
const bcrypt = require('bcryptjs');
const { env } = require('../src/config/environment');
const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const Area = require('../src/models/Area');
const { User } = require('../src/models/User');
const { Report } = require('../src/models/Report');
const { Engagement } = require('../src/models/Engagement');
const Comment = require('../src/models/Comment');
const { Validation } = require('../src/models/Validation');
const { StatusHistory } = require('../src/models/StatusHistory');
const { Notification } = require('../src/models/Notification');
const { Flag } = require('../src/models/Flag');
const Endorsement = require('../src/models/Endorsement');

const DEMO_PASSWORD = 'DemoPass1!';

async function seedDemoData() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run dev seed script in production environment.');
  }

  await Promise.all([
    Engagement.deleteMany({}),
    Comment.deleteMany({}),
    Validation.deleteMany({}),
    Notification.deleteMany({}),
    Flag.deleteMany({}),
    Endorsement.deleteMany({}),
    Report.deleteMany({}),
    User.deleteMany({}),
    Area.deleteMany({}),
  ]);
  if (StatusHistory.collection) await StatusHistory.collection.deleteMany({});

  const areas = await Area.insertMany([
    { name: 'Indiranagar', city: 'Bengaluru', wardNumber: 1 },
    { name: 'Koramangala', city: 'Bengaluru', wardNumber: 2 },
    { name: 'Jayanagar', city: 'Bengaluru', wardNumber: 3 },
  ]);
  const [ward1, ward2, ward3] = areas;

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const oldDate = new Date(Date.now() - 30 * 24 * 3600 * 1000);

  const userSpecs = [
    { name: 'Asha Citizen', email: 'citizen1@civicpulse.dev', role: 'user', areaId: ward1._id },
    { name: 'Vikram Resident', email: 'citizen2@civicpulse.dev', role: 'user', areaId: ward1._id },
    { name: 'Meera Neighbor', email: 'citizen3@civicpulse.dev', role: 'user', areaId: ward1._id },
    { name: 'Ravi Koramangala', email: 'citizen4@civicpulse.dev', role: 'user', areaId: ward2._id },
    {
      name: 'Indiranagar RWA',
      email: 'stakeholder@civicpulse.dev',
      role: 'stakeholder',
      organization: { name: 'Indiranagar RWA', type: 'RWA' },
      scope: { areaIds: [ward1._id, ward2._id], departments: [] },
      areaId: ward1._id,
    },
    {
      name: 'Ward 1 Officer',
      email: 'officer1@civicpulse.dev',
      role: 'authority',
      authorityLevel: 'ward_officer',
      scope: { areaIds: [ward1._id], departments: [] },
    },
    {
      name: 'Sanitation Dept Head',
      email: 'depthead@civicpulse.dev',
      role: 'authority',
      authorityLevel: 'department_head',
      scope: { areaIds: [ward1._id, ward2._id], departments: [] },
    },
    {
      name: 'City Commissioner',
      email: 'commissioner@civicpulse.dev',
      role: 'authority',
      authorityLevel: 'commissioner',
      scope: { areaIds: [ward1._id, ward2._id, ward3._id], departments: [] },
    },
    {
      name: 'Civic Moderator',
      email: 'moderator@civicpulse.dev',
      role: 'authority',
      authorityLevel: 'moderator',
      scope: { areaIds: [], departments: [] },
    },
    {
      name: 'System Admin',
      email: 'admin@civicpulse.dev',
      role: 'authority',
      authorityLevel: 'admin',
      scope: { areaIds: [], departments: [] },
    },
  ];

  const users = await User.insertMany(
    userSpecs.map((u) => ({
      ...u,
      passwordHash,
      approvalStatus: 'approved',
      isEmailVerified: true,
      createdAt: oldDate,
    }))
  );

  const byEmail = Object.fromEntries(users.map((u) => [u.email, u]));
  const c1 = byEmail['citizen1@civicpulse.dev'];
  const c2 = byEmail['citizen2@civicpulse.dev'];
  const c3 = byEmail['citizen3@civicpulse.dev'];
  const c4 = byEmail['citizen4@civicpulse.dev'];
  const officer1 = byEmail['officer1@civicpulse.dev'];
  const deptHead = byEmail['depthead@civicpulse.dev'];
  const ngo = byEmail['stakeholder@civicpulse.dev'];

  const now = Date.now();
  const hrsAgo = (h) => new Date(now - h * 3600 * 1000);

  // 1. Genuine well-validated report (VALIDATED, SUPPORTED)
  const validatedRep = await Report.create({
    title: 'Collapsed storm drain slab on 12th Main',
    description: 'Concrete cover broke overnight near the primary school gate.',
    category: 'ROADS',
    areaId: ward1._id,
    createdBy: c1._id,
    status: 'VALIDATED',
    credibility: { score: 0.81, state: 'SUPPORTED' },
    engagement: { supportCount: 4, commentCount: 1, shareCount: 1 },
    location: { type: 'Point', coordinates: [77.6412, 12.9784] },
    createdAt: hrsAgo(36),
  });
  await Validation.insertMany([
    { reportId: validatedRep._id, userId: c2._id, kind: 'CONFIRMS_ISSUE', createdAt: hrsAgo(30) },
    { reportId: validatedRep._id, userId: c3._id, kind: 'CONFIRMS_ISSUE', createdAt: hrsAgo(18) },
    { reportId: validatedRep._id, userId: c4._id, kind: 'CONFIRMS_ISSUE', createdAt: hrsAgo(4) },
  ]);
  await StatusHistory.create({
    reportId: validatedRep._id,
    oldStatus: 'REPORTED',
    newStatus: 'VALIDATED',
    actorRole: 'system',
    reason: 'Credibility reached SUPPORTED (score=0.81)',
    createdAt: hrsAgo(4),
  });
  await Endorsement.create({
    reportId: validatedRep._id,
    userId: ngo._id,
    organizationName: 'Indiranagar RWA',
    organizationType: 'RWA',
    note: 'Verified by morning walk volunteers.',
  });
  validatedRep.endorsements = [
    {
      organizationName: 'Indiranagar RWA',
      organizationType: 'RWA',
      note: 'Verified by morning walk volunteers.',
      createdAt: hrsAgo(3),
    },
  ];
  await validatedRep.save();

  // 2. Brigaded report staying low credibility (UNREVIEWED despite high support)
  await Report.create({
    title: 'Unverified viral park gate complaint',
    description: 'High social traffic spike without independent field validations.',
    category: 'OTHER',
    areaId: ward1._id,
    createdBy: c1._id,
    status: 'REPORTED',
    credibility: { score: 0.19, state: 'UNREVIEWED' },
    engagement: { supportCount: 250, commentCount: 12, shareCount: 45 },
    antiBrigading: { burstFlagged: true, burstFlaggedAt: hrsAgo(1), burstCount: 250 },
    createdAt: hrsAgo(2),
  });

  // 3. Unacknowledged report past 72h SLA
  await Report.create({
    title: 'Leaking potable water main near 8th Cross',
    description: 'Continuous water wastage from underground valve pit for 4 days.',
    category: 'WATER',
    areaId: ward1._id,
    createdBy: c2._id,
    status: 'REPORTED',
    credibility: { score: 0.52, state: 'UNREVIEWED' },
    createdAt: hrsAgo(80),
  });

  // 4. Escalated report (UNACK_72H already sent + notification)
  const escalatedRep = await Report.create({
    title: 'Sparking feeder pillar near metro exit',
    description: 'Exposed wiring posing shock hazard to pedestrians.',
    category: 'ELECTRICITY',
    areaId: ward1._id,
    createdBy: c3._id,
    status: 'VALIDATED',
    credibility: { score: 0.78, state: 'SUPPORTED' },
    escalationsSent: ['UNACK_72H'],
    createdAt: hrsAgo(96),
  });
  await Notification.create({
    userId: deptHead._id,
    type: 'ESCALATION',
    title: 'SLA Escalation: UNACK_72H',
    message: `Unacknowledged for 96h: "${escalatedRep.title}" escalated to Department Head.`,
    reportId: escalatedRep._id,
  });

  // 5. Resolved and community-confirmed report
  const resolvedRep = await Report.create({
    title: 'Overflowing market garbage bin cleared',
    description: 'Mixed waste cleared and daily collection bin restored.',
    category: 'SANITATION',
    areaId: ward1._id,
    createdBy: c1._id,
    status: 'VERIFIED_RESOLVED',
    credibility: { score: 0.85, state: 'SUPPORTED' },
    resolution: {
      confidence: 1,
      mode: 'COMMUNITY_VERIFIED',
      attemptNumber: 1,
      proposedBy: officer1._id,
      proposedAt: hrsAgo(12),
      verifiedBy: [c1._id, c2._id],
    },
    createdAt: hrsAgo(48),
  });
  await StatusHistory.insertMany([
    {
      reportId: resolvedRep._id,
      oldStatus: 'REPORTED',
      newStatus: 'ACKNOWLEDGED',
      changedBy: officer1._id,
      actorRole: 'ward_officer',
      reason: 'Crew scheduled',
      createdAt: hrsAgo(44),
    },
    {
      reportId: resolvedRep._id,
      oldStatus: 'ACKNOWLEDGED',
      newStatus: 'IN_PROGRESS',
      changedBy: officer1._id,
      actorRole: 'ward_officer',
      reason: 'Sanitation truck dispatched',
      createdAt: hrsAgo(30),
    },
    {
      reportId: resolvedRep._id,
      oldStatus: 'IN_PROGRESS',
      newStatus: 'PENDING_CONFIRMATION',
      changedBy: officer1._id,
      actorRole: 'ward_officer',
      reason: 'Bin replaced and street swept clean',
      createdAt: hrsAgo(12),
    },
    {
      reportId: resolvedRep._id,
      oldStatus: 'PENDING_CONFIRMATION',
      newStatus: 'VERIFIED_RESOLVED',
      actorRole: 'system',
      reason: 'Community verified with 2 distinct citizen confirmations',
      createdAt: hrsAgo(6),
    },
  ]);

  // 6..20 Additional realistic reports across wards & states
  const extraSpecs = [
    ['Broken footpath slabs outside CMH road', 'ROADS', ward1._id, 'ACKNOWLEDGED', 28],
    ['Dim streetlights along 100ft service lane', 'ELECTRICITY', ward1._id, 'IN_PROGRESS', 20],
    ['Pending closure: patched pothole near park', 'ROADS', ward1._id, 'PENDING_CONFIRMATION', 14],
    ['Disputed drain desilting behind complex', 'SANITATION', ward1._id, 'DISPUTED', 40],
    ['Reopened burst pipe on 6th Cross', 'WATER', ward1._id, 'REOPENED', 60],
    ['Blocked stormwater drain in 4th Block', 'SANITATION', ward2._id, 'REPORTED', 16],
    ['Low water pressure in 6th Block', 'WATER', ward2._id, 'ACKNOWLEDGED', 34],
    ['Exposed junction box near BDA complex', 'ELECTRICITY', ward2._id, 'IN_PROGRESS', 50],
    ['Fallen tree branch blocking 80ft road', 'OTHER', ward2._id, 'VERIFIED_RESOLVED', 72],
    ['Faded zebra crossing near school', 'ROADS', ward2._id, 'REPORTED', 8],
    ['Uncollected waste near market complex', 'SANITATION', ward3._id, 'REPORTED', 22],
    ['Streetlight pole leaning on 9th Main', 'ELECTRICITY', ward3._id, 'ACKNOWLEDGED', 42],
    ['Pothole cluster near 4th Block circle', 'ROADS', ward3._id, 'IN_PROGRESS', 65],
    ['Water tank overflow at park corner', 'WATER', ward3._id, 'VERIFIED_RESOLVED', 90],
    ['Damaged bus shelter bench', 'OTHER', ward3._id, 'UNDER_REVIEW', 12],
  ];

  await Report.insertMany(
    extraSpecs.map(([title, category, areaId, status, ageH]) => ({
      title,
      description: `${title} — reported by ward residents for municipal tracking.`,
      category,
      areaId,
      createdBy: c1._id,
      status,
      createdAt: hrsAgo(ageH),
    }))
  );

  const totalReports = await Report.countDocuments();
  return {
    areasCount: areas.length,
    usersCount: users.length,
    reportsCount: totalReports,
    loginTable: userSpecs.map((u) => ({
      role: u.authorityLevel ? `${u.role} (${u.authorityLevel})` : u.role,
      email: u.email,
      password: DEMO_PASSWORD,
    })),
  };
}

if (require.main === module) {
  if (env.NODE_ENV === 'production') {
    // eslint-disable-next-line no-console
    console.error('Refusing to run dev seed script in production.');
    process.exit(1);
  }
  connectDatabase(env.MONGODB_URI)
    .then(() => seedDemoData())
    .then(async (summary) => {
      // eslint-disable-next-line no-console
      console.log(
        `Seeded ${summary.areasCount} areas, ${summary.usersCount} users, and ${summary.reportsCount} reports.`
      );
      // eslint-disable-next-line no-console
      console.table(summary.loginTable);
      await disconnectDatabase();
    })
    .catch(async (err) => {
      // eslint-disable-next-line no-console
      console.error('Seed failed:', err);
      await disconnectDatabase();
      process.exit(1);
    });
}

module.exports = { seedDemoData, DEMO_PASSWORD };
