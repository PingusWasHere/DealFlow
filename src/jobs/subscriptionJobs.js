const cron = require('node-cron');
const Subscription = require('../models/Subscription');
const GuildSettings = require('../models/GuildSettings');
const { COLORS } = require('../config/constants');
const { buildCard, v2Payload } = require('../utils/discordUi');
const logger = require('../config/logger');

async function runSubscriptionScan(client) {
  const soon = new Date(Date.now() + 24 * 3_600_000);
  const subscriptions = await Subscription.find({
    status: { $in: ['ACTIVE', 'PAST_DUE'] },
    nextBillingAt: { $lte: soon }
  }).limit(1000);
  for (const subscription of subscriptions) {
    const overdueBy = Date.now() - subscription.nextBillingAt.getTime();
    if (overdueBy > subscription.gracePeriodDays * 86_400_000) subscription.status = 'PAST_DUE';
    const alreadyReminded = subscription.reminderSentAt
      && Date.now() - subscription.reminderSentAt.getTime() < 20 * 3_600_000;
    if (!alreadyReminded) {
      const settings = await GuildSettings.findOne({ guildId: subscription.guildId }).lean();
      const channel = settings?.managementChannelId
        ? await client.channels.fetch(settings.managementChannelId).catch(() => null)
        : null;
      if (channel?.isTextBased()) {
        await channel.send(v2Payload([buildCard({
          accentColor: subscription.status === 'PAST_DUE' ? COLORS.DANGER : COLORS.WARNING,
          title: `Subscription ${subscription.status === 'PAST_DUE' ? 'past due' : 'renewal due'}`,
          description: `<@${subscription.customerId}> • **${subscription.name}**`,
          sections: [
            `**Amount** ${subscription.amount} ${subscription.currency}\n**Next billing** <t:${Math.floor(subscription.nextBillingAt.getTime() / 1000)}:F>\n**Status** ${subscription.status}`
          ],
          footer: 'DealFlow subscription monitor • No automatic charge is performed'
        })], { suppressNotifications: true, allowedMentions: { parse: [] } }));
      }
      subscription.reminderSentAt = new Date();
    }
    await subscription.save();
  }
}

function startSubscriptionJobs(client) {
  return [cron.schedule('0 * * * *', () => runSubscriptionScan(client)
    .catch((error) => logger.error({ err: error }, 'Subscription scan failed')))];
}

module.exports = { runSubscriptionScan, startSubscriptionJobs };
