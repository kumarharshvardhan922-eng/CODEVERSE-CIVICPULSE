/**
 * Reconciles derived engagement counters (supportCount, commentCount, shareCount)
 * on all Report documents from the Engagement and Comment collections.
 */
const { env } = require('../src/config/environment');
const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { reconcileAllEngagement } = require('../src/services/engagementService');

async function main() {
  await connectDatabase(env.MONGODB_URI);
  const report = await reconcileAllEngagement();
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(report, null, 2));
  await disconnectDatabase();
}

main().catch(async (err) => {
  // eslint-disable-next-line no-console
  console.error('Reconcile failed:', err);
  await disconnectDatabase();
  process.exit(1);
});
