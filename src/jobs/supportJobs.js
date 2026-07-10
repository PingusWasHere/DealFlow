const cron = require('node-cron');
const SupportTicket = require('../models/SupportTicket');
const GuildSettings = require('../models/GuildSettings');
const { COLORS } = require('../config/constants');
const { buildCard, v2Payload } = require('../utils/discordUi');
const logger = require('../config/logger');

async function runSupportSlaScan(client) {
  const tickets = await SupportTicket.find({
    status: { $nin: ['RESOLVED', 'CLOSED'] },
    firstResponseAt: null,
    firstResponseDueAt: { $lte: new Date() },
    $or: [{ alertSentAt: null }, { alertSentAt: { $lte: new Date(Date.now() - 6 * 3_600_000) } }]
  }).limit(500);
  for (const ticket of tickets) {
    const settings = await GuildSettings.findOne({ guildId: ticket.guildId }).lean();
    const channel = settings?.managementChannelId ? await client.channels.fetch(settings.managementChannelId).catch(() => null) : null;
    if (channel?.isTextBased()) {
      await channel.send(v2Payload([buildCard({
        accentColor: COLORS.DANGER,
        title: `Support SLA missed • ${ticket.ticketId}`,
        description: `**${ticket.subject}**\nCustomer <@${ticket.customerId}> has not received a recorded staff response.`,
        sections: [`**Priority** ${ticket.priority}\n**Response target** <t:${Math.floor(ticket.firstResponseDueAt.getTime() / 1000)}:R>\n**Channel** <#${ticket.channelId}>`],
        footer: 'DealFlow support monitor • Alerts repeat no more than every six hours'
      })], { suppressNotifications: true, allowedMentions: { parse: [] } }));
      ticket.alertSentAt = new Date();
      await ticket.save();
    }
  }
}

function startSupportJobs(client) {
  return [cron.schedule('*/15 * * * *', () => runSupportSlaScan(client).catch((error) => logger.error({ err: error }, 'Support SLA scan failed')))];
}

module.exports = { runSupportSlaScan, startSupportJobs };
