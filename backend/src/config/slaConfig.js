// example SLA, tune in pilot

module.exports = {
  ACK_SLA_HOURS: Number(process.env.ACK_SLA_HOURS || 72),
  RESOLVE_SLA_DAYS: Number(process.env.RESOLVE_SLA_DAYS || 7),
  ESCALATE_COMMISSIONER_DAYS: Number(process.env.ESCALATE_COMMISSIONER_DAYS || 15),
  categorySeverity: {
    ELECTRICITY: 4,
    WATER: 4,
    SANITATION: 3,
    ROADS: 3,
    OTHER: 2,
  },
  EMAIL_DELIVERY_ENABLED: process.env.EMAIL_DELIVERY_ENABLED === 'true',
};
