// starting hypothesis, tune with real data

const parsedDecay = Number(process.env.RANKING_DECAY_EXPONENT);

module.exports = {
  // Prominence P = supportWeight*S + commentWeight*C + shareWeight*H
  weights: {
    support: 1,
    comment: 2,
    share: 3,
  },
  // Time decay exponent b in R = P / (1 + a)^b
  decayExponent: Number.isFinite(parsedDecay) && parsedDecay >= 0 ? parsedDecay : 1.5,
  // Anti-brigading thresholds (starting hypothesis, tune with real data)
  antiBrigading: {
    burstWindowMinutes: 10,
    burstThreshold: 15,
    commentRateWindowMs: 15 * 60 * 1000,
    commentRateMaxPerUser: Number(process.env.COMMENT_RATE_LIMIT_MAX || 20),
    shareRateWindowMs: 15 * 60 * 1000,
    shareRateMaxPerUser: Number(process.env.SHARE_RATE_LIMIT_MAX || 20),
  },
};
