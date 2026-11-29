/**
 * Dev-only script to simulate time passing for SLA escalations.
 * Usage: node scripts/simulate-escalation.js <advanceHours> [reportId]
 */
const { env } = require('../src/config/environment');
const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { Report } = require('../src/models/Report');
const { evaluateEscalations } = require('../src/services/escalationService');

async function main() {
  if (env.NODE_ENV === 'production') {
    // eslint-disable-next-line no-console
    console.error('simulate-escalation is disabled in production.');
    process.exit(1);
  }

  const advanceHours = Number(process.argv[2] || 73);
  const reportId = process.argv[3] || null;

  await connectDatabase(env.MONGODB_URI);
  if (reportId) {
    const rep = await Report.findById(reportId);
    if (rep) {
      const shifted = new Date(
        new Date(rep.createdAt).getTime() - advanceHours * 3600 * 1000
      );
      await Report.collection.updateOne({ _id: rep._id }, { $set: { createdAt: shifted } });
    }
  }
  const simulatedNow = reportId
    ? new Date()
    : new Date(Date.now() + advanceHours * 3600 * 1000);
  const triggered = await evaluateEscalations(simulatedNow);
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ advanceHours, triggered }, null, 2));
  await disconnectDatabase();
}

main().catch(async (err) => {
  // eslint-disable-next-line no-console
  console.error('simulate-escalation failed:', err);
  await disconnectDatabase();
  process.exit(1);
});
