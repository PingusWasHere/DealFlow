const cron = require('node-cron');
const GuildSettings = require('../models/GuildSettings');
const Order = require('../models/Order');
const { COLORS, ORDER_STATUS } = require('../config/constants');
const { buildCard, v2Payload } = require('../utils/discordUi');
const logger = require('../config/logger');

const CLOSED_STATUSES = [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED];

async function runDeadlineScan(client) {
  const orders = await Order.find({
    deadline: { $ne: null },
    status: { $nin: CLOSED_STATUSES },
    deletedAt: null
  }).limit(1000);
  const now = Date.now();

  for (const order of orders) {
    const settings = await GuildSettings.findOne({ guildId: order.guildId }).lean();
    const thresholds = settings?.remindersHours || [24, 6, 1];
    const remainingHours = (order.deadline.getTime() - now) / 3_600_000;
    let key = null;
    let title = null;
    let color = COLORS.WARNING;

    if (remainingHours <= 0 && !order.remindersSent.includes('overdue')) {
      key = 'overdue';
      title = 'Order overdue';
      color = COLORS.DANGER;
    } else {
      const threshold = [...thresholds].sort((a, b) => a - b)
        .find((hours) => remainingHours > 0 && remainingHours <= hours && !order.remindersSent.includes(`${hours}h`));
      if (threshold !== undefined) {
        key = `${threshold}h`;
        title = `${threshold} hour${threshold === 1 ? '' : 's'} remaining`;
      }
    }
    if (!key) continue;

    const channel = await client.channels.fetch(order.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      const components = [buildCard({
        accentColor: color,
        title: `⏰ ${title}`,
        description: `<@${order.customerId}>${order.assignedStaffId ? ` • <@${order.assignedStaffId}>` : ''}`,
        sections: [
          `Order **${order.orderId}** reaches its deadline <t:${Math.floor(order.deadline.getTime() / 1000)}:R>.`,
          `**Current progress** ${order.progress}%\n**Status** ${order.status}`
        ],
        footer: 'Scheduled DealFlow reminder • Native Discord notification'
      })];
      await channel.send(v2Payload(components, {
        allowedMentions: { users: [order.customerId, order.assignedStaffId].filter(Boolean) }
      })).catch((error) => logger.warn({ err: error, orderId: order.orderId }, 'Reminder could not be sent'));
    }
    order.remindersSent.push(key);
    await order.save();
  }
}

function startDeadlineJobs(client) {
  const task = cron.schedule('*/15 * * * *', () => {
    runDeadlineScan(client).catch((error) => logger.error({ err: error }, 'Deadline scan failed'));
  });
  return [task];
}

module.exports = { runDeadlineScan, startDeadlineJobs };
