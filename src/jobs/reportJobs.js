const cron = require('node-cron');
const GuildSettings = require('../models/GuildSettings');
const { COLORS } = require('../config/constants');
const { formatMoney } = require('../utils/format');
const { buildCard, v2Payload } = require('../utils/discordUi');
const { getOverview } = require('../services/statsService');
const logger = require('../config/logger');
const env = require('../config/env');

async function sendReports(client, kind) {
  const enabledPath = kind === 'daily' ? 'reports.dailyEnabled' : 'reports.weeklyEnabled';
  const settingsList = await GuildSettings.find({ managementChannelId: { $ne: null }, [enabledPath]: true });
  const days = kind === 'daily' ? 1 : 7;
  const from = new Date(Date.now() - days * 86_400_000);

  for (const settings of settingsList) {
    const stats = await getOverview(settings.guildId, from);
    const channel = await client.channels.fetch(settings.managementChannelId).catch(() => null);
    if (!channel?.isTextBased()) continue;
    const title = kind === 'daily' ? 'Daily report' : 'Weekly report';
    const components = [buildCard({
      accentColor: COLORS.PRIMARY,
      title: `📊 ${settings.shopName} • ${title}`,
      description: `Reporting period: ${days} day${days === 1 ? '' : 's'}.`,
      sections: [
        `**New orders** ${stats.total}\n**Completed** ${stats.completed}\n**Active** ${stats.active}`,
        `**Overdue** ${stats.overdue}\n**Disputes** ${stats.disputes}\n**Confirmed revenue** ${formatMoney(stats.confirmedRevenue, 'EUR')}`,
        `**At-risk FlowPulse** ${stats.atRisk}\n**Critical cases** ${stats.critical}\n**Average risk** ${stats.averageRisk.toFixed(1)} / 100`,
        `**Average rating** ${stats.averageRating.toFixed(2)} / 5\n**Verified reviews** ${stats.reviewCount}`
      ],
      footer: 'Automated DealFlow report • Data displayed exclusively inside Discord'
    })];
    await channel.send(v2Payload(components, { suppressNotifications: true }))
      .catch((error) => logger.warn({ err: error, guildId: settings.guildId }, 'Report could not be sent'));
  }
}

function startReportJobs(client) {
  return [
    cron.schedule('0 9 * * *', () => sendReports(client, 'daily').catch((error) => logger.error({ err: error }, 'Daily reports failed')), { timezone: env.timezone }),
    cron.schedule('0 9 * * 1', () => sendReports(client, 'weekly').catch((error) => logger.error({ err: error }, 'Weekly reports failed')), { timezone: env.timezone })
  ];
}

module.exports = { sendReports, startReportJobs };
