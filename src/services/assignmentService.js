const Order = require('../models/Order');
const StaffMember = require('../models/StaffMember');
const { ORDER_STATUS } = require('../config/constants');
const { assignStaff } = require('./orderService');
const { scoreCandidate, specialtyMatches } = require('./assignmentScoring');

const CLOSED_STATUSES = [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED];

async function autoAssignStaff({ client, order, actorId }) {
  const [staffMembers, workloadRows] = await Promise.all([
    StaffMember.find({
      guildId: order.guildId,
      available: true,
      assignmentsPaused: false
    }),
    Order.aggregate([
      {
        $match: {
          guildId: order.guildId,
          assignedStaffId: { $ne: null },
          status: { $nin: CLOSED_STATUSES },
          deletedAt: null
        }
      },
      { $group: { _id: '$assignedStaffId', count: { $sum: 1 } } }
    ])
  ]);

  const workloads = new Map(workloadRows.map((row) => [row._id, row.count]));
  const candidates = staffMembers
    .map((staff) => {
      const activeCount = workloads.get(staff.userId) || 0;
      return {
        staff,
        activeCount,
        matchesSpecialty: specialtyMatches(staff, order.productSnapshot),
        score: scoreCandidate({ staff, activeCount, productSnapshot: order.productSnapshot })
      };
    })
    .filter((candidate) => candidate.activeCount < candidate.staff.maxActiveOrders)
    .sort((left, right) => right.score - left.score || left.activeCount - right.activeCount);

  const selected = candidates[0];
  if (!selected) {
    throw new Error('No available staff member has remaining capacity.');
  }

  await assignStaff({
    client,
    order,
    staffId: selected.staff.userId,
    actorId
  });

  return {
    staffId: selected.staff.userId,
    activeCount: selected.activeCount,
    maximum: selected.staff.maxActiveOrders,
    matchesSpecialty: selected.matchesSpecialty,
    score: Math.round(selected.score)
  };
}

module.exports = { autoAssignStaff };
