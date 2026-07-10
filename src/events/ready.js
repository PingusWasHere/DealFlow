const { ActivityType } = require('discord.js');
const logger = require('../config/logger');

function onReady(client) {
  client.user.setPresence({
    activities: [{ name: 'your Discord orders', type: ActivityType.Watching }],
    status: 'online'
  });
  logger.info({ user: client.user.tag, guilds: client.guilds.cache.size }, 'DealFlow is connected');
}

module.exports = { onReady };
