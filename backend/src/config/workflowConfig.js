// initial values, tune in pilot

module.exports = {
  // Minimum distinct eligible citizen confirmations needed for COMMUNITY_VERIFIED
  requiredConfirmations: 2,
  // If fewer than requiredConfirmations eligible users exist in an area, reporter alone can confirm
  singleConfirmedThresholdUsers: 2,
  // Days after which unconfirmed PENDING_CONFIRMATION is surfaced to moderators (no auto-resolve)
  pendingConfirmationStaleDays: 14,
};
