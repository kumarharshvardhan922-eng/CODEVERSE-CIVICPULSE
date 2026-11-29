const cron = require('node-cron');
const { Report } = require('../models/Report');
const { User } = require('../models/User');
const slaConfig = require('../config/slaConfig');
const { recordAudit } = require('./auditService');
const notificationService = require('./notificationService');
const logger = require('../utils/logger');

const ESCALATION_RULES = [
  {
    level: 'UNACK_72H',
    targetAuthorityLevel: 'department_head',
    appliesTo: (report, ageHours) =>
      ['REPORTED', 'VALIDATED'].includes(report.status) &&
      ageHours >= slaConfig.ACK_SLA_HOURS,
    buildMessage: (report, ageHours) =>
      `Unacknowledged for ${Math.floor(ageHours)}h (>= ${slaConfig.ACK_SLA_HOURS}h SLA): "${report.title}" escalated to Department Head.`,
  },
  {
    level: 'UNRESOLVED_7D',
    targetAuthorityLevel: 'department_head',
    appliesTo: (report, ageHours) =>
      report.status !== 'VERIFIED_RESOLVED' &&
      ageHours >= slaConfig.RESOLVE_SLA_DAYS * 24,
    buildMessage: (report, ageHours) =>
      `Unresolved for ${Math.floor(ageHours / 24)} days (>= ${slaConfig.RESOLVE_SLA_DAYS}d SLA): "${report.title}" escalated to Department Head.`,
  },
  {
    level: 'UNRESOLVED_15D',
    targetAuthorityLevel: 'commissioner',
    appliesTo: (report, ageHours) =>
      report.status !== 'VERIFIED_RESOLVED' &&
      ageHours >= slaConfig.ESCALATE_COMMISSIONER_DAYS * 24,
    buildMessage: (report, ageHours) =>
      `Unresolved for ${Math.floor(ageHours / 24)} days (>= ${slaConfig.ESCALATE_COMMISSIONER_DAYS}d SLA): "${report.title}" escalated to Commissioner.`,
  },
];

async function findTargetAuthorities(areaId, authorityLevel) {
  const scoped = await User.find({
    role: 'authority',
    authorityLevel,
    approvalStatus: 'approved',
    'scope.areaIds': areaId,
  })
    .select('_id')
    .lean();

  if (scoped.length > 0) return scoped;

  return User.find({
    role: 'authority',
    authorityLevel,
    approvalStatus: 'approved',
  })
    .select('_id')
    .lean();
}

/**
 * Evaluates all active reports against SLA escalation rules idempotently.
 * Each escalation level fires at most once per report, writes an AuditLog entry,
 * and creates in-app notifications for the target authority level.
 */
async function evaluateEscalations(now = new Date()) {
  const reports = await Report.find({
    status: { $ne: 'VERIFIED_RESOLVED' },
    isHidden: { $ne: true },
    mergedInto: null,
  });

  const triggered = [];

  for (const report of reports) {
    const ageHours =
      (now.getTime() - new Date(report.createdAt).getTime()) / (1000 * 60 * 60);
    const alreadySent = new Set(report.escalationsSent || []);

    for (const rule of ESCALATION_RULES) {
      if (alreadySent.has(rule.level)) continue;
      if (!rule.appliesTo(report, ageHours)) continue;

      // Atomically claim this escalation level to stay idempotent under concurrent runs.
      const claimed = await Report.findOneAndUpdate(
        { _id: report._id, escalationsSent: { $ne: rule.level } },
        { $addToSet: { escalationsSent: rule.level } },
        { new: true }
      );
      if (!claimed) continue;

      const message = rule.buildMessage(report, ageHours);
      const targets = await findTargetAuthorities(
        report.areaId,
        rule.targetAuthorityLevel
      );

      for (const target of targets) {
        await notificationService.createNotification({
          userId: target._id,
          type: 'ESCALATION',
          title: `SLA Escalation: ${rule.level}`,
          message,
          reportId: report._id,
        });
      }

      await recordAudit({
        actorId: null,
        action: 'SLA_ESCALATION',
        targetType: 'Report',
        targetId: report._id,
        after: {
          level: rule.level,
          targetAuthorityLevel: rule.targetAuthorityLevel,
          notifiedUserCount: targets.length,
          ageHours: Math.round(ageHours * 100) / 100,
        },
      });

      triggered.push({
        reportId: String(report._id),
        level: rule.level,
        targetAuthorityLevel: rule.targetAuthorityLevel,
        notifiedCount: targets.length,
      });
    }
  }

  return triggered;
}

let cronTask = null;

function startEscalationScheduler() {
  if (cronTask) return cronTask;
  cronTask = cron.schedule('*/15 * * * *', async () => {
    try {
      const result = await evaluateEscalations(new Date());
      if (result.length > 0) {
        logger.info({ count: result.length }, 'SLA escalations triggered');
      }
    } catch (err) {
      logger.error({ err }, 'SLA escalation cron run failed');
    }
  });
  return cronTask;
}

function stopEscalationScheduler() {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
}

module.exports = {
  ESCALATION_RULES,
  evaluateEscalations,
  startEscalationScheduler,
  stopEscalationScheduler,
};
