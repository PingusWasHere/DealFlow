const AuditLog = require('../models/AuditLog');
const Order = require('../models/Order');
const StaffMember = require('../models/StaffMember');
const { ORDER_STATUS, PAYMENT_STATUS } = require('../config/constants');

const CLOSED_STATUSES = [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED];
const PRODUCTION_STATUSES = [
  ORDER_STATUS.PAYMENT_CONFIRMED,
  ORDER_STATUS.IN_PRODUCTION,
  ORDER_STATUS.WAITING_FOR_CUSTOMER,
  ORDER_STATUS.REVISION_REQUESTED,
  ORDER_STATUS.READY_FOR_DELIVERY,
  ORDER_STATUS.DELIVERED
];

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function hoursBetween(earlier, later) {
  return Math.max(0, (later.getTime() - earlier.getTime()) / 3_600_000);
}

function levelForScore(score) {
  if (score >= 80) return 'CRITICAL';
  if (score >= 60) return 'AT_RISK';
  if (score >= 30) return 'WATCH';
  return 'STABLE';
}

function calculateFlowPulse({ order, auditLogs = [], staff = null, activeStaffOrders = 0, now = new Date() }) {
  const previousScore = order.flowPulse?.score || 0;
  if (CLOSED_STATUSES.includes(order.status)) {
    return {
      score: 0,
      level: 'STABLE',
      confidence: 100,
      trend: previousScore > 5 ? 'FALLING' : 'STABLE',
      delta: -previousScore,
      factors: [],
      recommendations: [],
      calculatedAt: now
    };
  }

  const factors = [];
  const recommendations = new Map();
  let score = 0;

  function addFactor(code, label, points, evidence, recommendation = null) {
    const safePoints = Math.max(0, Math.round(points));
    if (!safePoints) return;
    factors.push({ code, label, points: safePoints, evidence });
    score += safePoints;
    if (recommendation) {
      const existing = recommendations.get(recommendation.code);
      if (!existing || existing.priority < recommendation.priority) {
        recommendations.set(recommendation.code, recommendation);
      }
    }
  }

  if (order.status === ORDER_STATUS.DISPUTED) {
    addFactor('DISPUTE_OPEN', 'Active dispute', 45, 'The order is currently under dispute.', {
      code: 'REVIEW_DISPUTE', label: 'Centralize evidence and assign a moderator', priority: 100
    });
  }

  if (!order.deadline) {
    addFactor('NO_DEADLINE', 'Missing deadline', 10, 'No deadline is available to measure the delivery trajectory.', {
      code: 'SET_DEADLINE', label: 'Set a deadline with the customer', priority: 75
    });
  } else {
    const remainingHours = (order.deadline.getTime() - now.getTime()) / 3_600_000;
    if (remainingHours <= 0) {
      const overdueHours = Math.abs(remainingHours);
      addFactor('OVERDUE', 'Order overdue', Math.min(40, 25 + overdueHours / 12), `The deadline was missed by ${Math.ceil(overdueHours)} hours.`, {
        code: 'RECOVER_DEADLINE', label: 'Reschedule or reassign immediately', priority: 100
      });
    } else {
      const createdAt = new Date(order.createdAt || now);
      const totalHours = Math.max(1, hoursBetween(createdAt, order.deadline));
      const elapsedHours = hoursBetween(createdAt, now);
      const expectedProgress = clamp((elapsedHours / totalHours) * 100, 0, 100);
      const paceGap = expectedProgress - (order.progress || 0);

      if (paceGap >= 12) {
        addFactor('PACE_GAP', 'Progress below trajectory', Math.min(30, paceGap * 0.45), `Expected progress is ${Math.round(expectedProgress)}%; actual progress is ${order.progress || 0}%.`, {
          code: 'UPDATE_PLAN', label: 'Request a progress update and adjust the plan', priority: 85
        });
      }
      if (remainingHours <= 24 && (order.progress || 0) < 80) {
        addFactor('DEADLINE_PRESSURE', 'Deadline imminent', 16, `${Math.ceil(remainingHours)} hours remain with ${order.progress || 0}% progress.`, {
          code: 'PROTECT_DEADLINE', label: 'Prioritize the order or extend it with a reason', priority: 90
        });
      } else if (remainingHours <= 48 && (order.progress || 0) < 60) {
        addFactor('DEADLINE_PRESSURE', 'Deadline approaching', 9, `${Math.ceil(remainingHours)} hours remain with ${order.progress || 0}% progress.`, {
          code: 'CHECK_PROGRESS', label: 'Check staff capacity', priority: 70
        });
      }
    }
  }

  if (!order.assignedStaffId) {
    addFactor('UNASSIGNED', 'No staff assigned', 22, 'The order has no operational owner.', {
      code: 'AUTO_ASSIGN', label: 'Run /order autoassign', priority: 95
    });
  } else if (staff) {
    const capacity = Math.max(1, staff.maxActiveOrders || 1);
    const workloadRatio = activeStaffOrders / capacity;
    if (!staff.available || staff.assignmentsPaused) {
      addFactor('STAFF_UNAVAILABLE', 'Assigned staff unavailable', 18, 'The assigned member is unavailable or assignments are paused.', {
        code: 'REASSIGN', label: 'Reassign to an available staff member', priority: 90
      });
    } else if (workloadRatio >= 1) {
      addFactor('STAFF_OVER_CAPACITY', 'Staff at maximum capacity', 17, `${activeStaffOrders} active orders for a capacity of ${capacity}.`, {
        code: 'BALANCE_LOAD', label: 'Rebalance staff workload', priority: 85
      });
    } else if (workloadRatio >= 0.8) {
      addFactor('STAFF_HIGH_LOAD', 'High staff workload', 9, `${activeStaffOrders} active orders for a capacity of ${capacity}.`, {
        code: 'MONITOR_LOAD', label: 'Monitor workload or prepare reassignment', priority: 60
      });
    }
  }

  const latestActivity = auditLogs[0]?.createdAt || order.updatedAt || order.createdAt || now;
  const inactiveHours = hoursBetween(new Date(latestActivity), now);
  const waitingForCustomer = order.status === ORDER_STATUS.WAITING_FOR_CUSTOMER;
  if (inactiveHours >= 72) {
    addFactor('INACTIVE', 'Inactive order', waitingForCustomer ? 10 : 20, `No important action for ${Math.floor(inactiveHours)} hours.`, {
      code: waitingForCustomer ? 'REMIND_CUSTOMER' : 'NOTIFY_STAFF',
      label: waitingForCustomer ? 'Remind the customer' : 'Notify the assigned staff member',
      priority: 80
    });
  } else if (inactiveHours >= 36) {
    addFactor('INACTIVE', 'Low activity', waitingForCustomer ? 5 : 12, `The last important action was ${Math.floor(inactiveHours)} hours ago.`, {
      code: waitingForCustomer ? 'REMIND_CUSTOMER' : 'CHECK_PROGRESS',
      label: waitingForCustomer ? 'Remind the customer' : 'Request a progress update',
      priority: 60
    });
  }

  if (PRODUCTION_STATUSES.includes(order.status)
    && ![PAYMENT_STATUS.PAYMENT_CONFIRMED, PAYMENT_STATUS.PARTIALLY_PAID].includes(order.payment.status)) {
    addFactor('PAYMENT_UNCONFIRMED', 'Production without confirmed payment', 14, `Payment status: ${order.payment.status}.`, {
      code: 'VERIFY_PAYMENT', label: 'Verify or confirm the payment', priority: 88
    });
  }

  const revisionCount = order.statusHistory.filter((entry) => entry.to === ORDER_STATUS.REVISION_REQUESTED).length;
  if (revisionCount >= 3) {
    addFactor('REVISION_PRESSURE', 'High revision pressure', 18, `${revisionCount} revision requests were recorded.`, {
      code: 'REVIEW_SCOPE', label: 'Revalidate scope and revision limits', priority: 82
    });
  } else if (revisionCount === 2) {
    addFactor('REVISION_PRESSURE', 'Repeated revisions', 10, 'Two revision requests were recorded.', {
      code: 'REVIEW_SCOPE', label: 'Clarify the remaining changes', priority: 65
    });
  } else if (revisionCount === 1) {
    addFactor('REVISION_PRESSURE', 'Revision in progress', 4, 'One revision request is recorded.');
  }

  const extensionCount = order.deadlineHistory?.length || 0;
  if (extensionCount >= 2) {
    addFactor('REPEATED_EXTENSIONS', 'Repeated deadline extensions', Math.min(15, extensionCount * 4), `${extensionCount} deadline changes were recorded.`, {
      code: 'REBASELINE', label: 'Agree on a realistic new baseline', priority: 72
    });
  }

  if ([ORDER_STATUS.READY_FOR_DELIVERY, ORDER_STATUS.DELIVERED].includes(order.status) && !order.deliveries.length) {
    addFactor('MISSING_DELIVERY', 'Missing delivery', 22, 'The status indicates delivery, but no deliverable is recorded.', {
      code: 'UPLOAD_DELIVERY', label: 'Upload the deliverable in the delivery thread', priority: 95
    });
  }

  score = clamp(Math.round(score), 0, 100);
  const auditConfidence = Math.min(20, auditLogs.length * 4);
  const confidence = clamp(
    35
      + (order.deadline ? 20 : 0)
      + auditConfidence
      + (order.assignedStaffId ? 10 : 0)
      + (order.payment.status !== PAYMENT_STATUS.NOT_REQUESTED ? 10 : 0)
      + ((order.progress || 0) > 0 ? 5 : 0),
    0,
    100
  );
  const delta = clamp(score - previousScore, -100, 100);
  const trend = delta >= 6 ? 'RISING' : delta <= -6 ? 'FALLING' : 'STABLE';

  return {
    score,
    level: levelForScore(score),
    confidence,
    trend,
    delta,
    factors: factors.sort((left, right) => right.points - left.points).slice(0, 8),
    recommendations: [...recommendations.values()].sort((left, right) => right.priority - left.priority).slice(0, 6),
    calculatedAt: now
  };
}

async function refreshFlowPulse(order, { save = true, now = new Date() } = {}) {
  const [auditLogs, staff, activeStaffOrders] = await Promise.all([
    AuditLog.find({ guildId: order.guildId, orderId: order._id }).sort({ createdAt: -1 }).limit(20).lean(),
    order.assignedStaffId
      ? StaffMember.findOne({ guildId: order.guildId, userId: order.assignedStaffId }).lean()
      : null,
    order.assignedStaffId
      ? Order.countDocuments({
        guildId: order.guildId,
        assignedStaffId: order.assignedStaffId,
        status: { $nin: CLOSED_STATUSES },
        deletedAt: null
      })
      : 0
  ]);

  const lastAlertAt = order.flowPulse?.lastAlertAt || null;
  const pulse = calculateFlowPulse({ order, auditLogs, staff, activeStaffOrders, now });
  order.flowPulse = { ...pulse, lastAlertAt };
  if (save) await order.save();
  return pulse;
}

module.exports = { calculateFlowPulse, levelForScore, refreshFlowPulse };
