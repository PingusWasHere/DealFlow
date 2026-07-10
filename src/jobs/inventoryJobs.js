const cron = require('node-cron');
const InventoryItem = require('../models/InventoryItem');
const Product = require('../models/Product');
const GuildSettings = require('../models/GuildSettings');
const { COLORS } = require('../config/constants');
const { buildCard, v2Payload } = require('../utils/discordUi');
const logger = require('../config/logger');

async function runInventoryScan(client) {
  const items = await InventoryItem.find({
    $or: [{ lowStockAlertedAt: null }, { lowStockAlertedAt: { $lte: new Date(Date.now() - 24 * 3_600_000) } }]
  }).limit(1000);
  for (const item of items) {
    const available = item.mode === 'COUNTED'
      ? item.quantity
      : item.secrets.filter((secret) => secret.status === 'AVAILABLE').length;
    if (available > item.lowStockThreshold) continue;
    const [product, settings] = await Promise.all([
      Product.findById(item.productId).lean(),
      GuildSettings.findOne({ guildId: item.guildId }).lean()
    ]);
    const channel = settings?.managementChannelId ? await client.channels.fetch(settings.managementChannelId).catch(() => null) : null;
    if (!product || !channel?.isTextBased()) continue;
    await channel.send(v2Payload([buildCard({
      accentColor: COLORS.DANGER,
      title: `Low inventory • ${product.name}`,
      description: `Only **${available}** item${available === 1 ? '' : 's'} remain available.`,
      sections: [`**Mode** ${item.mode}\n**Alert threshold** ${item.lowStockThreshold}\n**Product ID** \`${item.productId}\``],
      footer: 'Inventory alerts repeat no more than once every 24 hours'
    })], { suppressNotifications: true }));
    item.lowStockAlertedAt = new Date();
    await item.save();
  }
}

function startInventoryJobs(client) {
  return [cron.schedule('15 * * * *', () => runInventoryScan(client).catch((error) => logger.error({ err: error }, 'Inventory scan failed')))];
}

module.exports = { runInventoryScan, startInventoryJobs };
