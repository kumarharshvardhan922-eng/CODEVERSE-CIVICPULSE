// initial, tune in pilot

module.exports = {
  weights: {
    E: 0.35,
    V: 0.40,
    T: 0.15,
    P: 0.10,
  },
  minUniqueValidators: 3,
  supportedScoreThreshold: 0.6,
  newAccountAgeDays: 7,
  newAccountWeight: 0.5,
  flaggedVoteWeight: 0.25,
  // Integrity check thresholds
  burstWindowMinutes: 5,
  burstCountThreshold: 5,
  sameIpClusterThreshold: 3,
  perUserRapidWindowMinutes: 10,
  perUserRapidThreshold: 5,
  // Duplicate detection
  duplicateWindowDays: 7,
  duplicateSimilarityThreshold: 0.3,
};
