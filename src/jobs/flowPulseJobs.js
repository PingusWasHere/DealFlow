const cron = require('node-cron');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const Order = require('../models/Order');
const { ORDER_STATUS } = require('../config/constants');
const { buildFlowPulseComponents, v2Payload } = require('../utils/discordUi');
const { recordAudit } = require('../services/auditService');
const { shouldAlert } = require('../services/flowPulseAlertPolicy');
const { refreshFlowPulse } = require('../services/flowPulseService');
const logger = require('../config/logger');

const CLOSED_STATUSES = [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED];
function buildAlertActions(order) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`order:pulse:${order.id}`)
      .setLabel('Recalculate FlowPulse')
      .setStyle(ButtonStyle.Secondary)
  );
  if (order.channelId && order.messageId) {
    row.addComponents(
      new ButtonBuilder()
        .setLabel('Open order')
        .setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/channels/${order.guildId}/${order.channelId}/${order.messageId}`)
    );
  }
  if (!order.assignedStaffId) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`order:autoassign:${order.id}`)
        .setLabel('Auto-assign')
        .setStyle(ButtonStyle.Primary)
    );
  }
  return row;
}

async function runFlowPulseScan(client) {
  const orders = await Order.find({
    status: { $nin: CLOSED_STATUSES },
    deletedAt: null
  }).limit(1000);
  const settingsCache = new Map();
  const now = new Date();

  for (const order of orders) {
    try {
      const previousScore = order.flowPulse?.score || 0;
      const previousLastAlertAt = order.flowPulse?.lastAlertAt || null;
      const pulse = await refreshFlowPulse(order, { now });
      order.flowPulse.lastAlertAt = previousLastAlertAt;
      if (!shouldAlert(order, previousScore, pulse, now)) continue;

      let settings = settingsCache.get(order.guildId);
      if (settings === undefined) {
        settings = await GuildSettings.findOne({ guildId: order.guildId }).lean();
        settingsCache.set(order.guildId, settings || null);
      }
      const targetId = order.staffThreadId || settings?.managementChannelId;
      const channel = targetId ? await client.channels.fetch(targetId).catch(() => null) : null;
      if (!channel?.isTextBased()) continue;

      const components = buildFlowPulseComponents(order, pulse, {
        actions: [buildAlertActions(order)]
      });
      await channel.send(v2Payload(components, {
        allowedMentions: { parse: [] }
      }));

      order.flowPulse.lastAlertAt = now;
      await order.save();
      await recordAudit({
        guildId: order.guildId,
        order,
        actorId: client.user.id,
        action: 'FLOW_PULSE_ALERTED',
        after: { score: pulse.score, level: pulse.level, trend: pulse.trend }
      });
    } catch (error) {
      logger.warn({ err: error, orderId: order.orderId }, 'FlowPulse analysis failed');
    }
  }
}

function startFlowPulseJobs(client) {
  return [
    cron.schedule('*/30 * * * *', () => {
      runFlowPulseScan(client).catch((error) => logger.error({ err: error }, 'FlowPulse scan failed'));
    })
  ];
}

module.exports = { buildAlertActions, runFlowPulseScan, startFlowPulseJobs };
