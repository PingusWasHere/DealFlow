const { REST, Routes } = require('discord.js');
const env = require('../src/config/env');
const logger = require('../src/config/logger');
const { commands } = require('../src/commands/definitions');

async function main() {
  const rest = new REST({ version: '10' }).setToken(env.discordToken);
  const route = env.guildId
    ? Routes.applicationGuildCommands(env.clientId, env.guildId)
    : Routes.applicationCommands(env.clientId);
  await rest.put(route, { body: commands });
  logger.info({ count: commands.length, scope: env.guildId ? `guild:${env.guildId}` : 'global' }, 'Slash commands registered');
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Slash command deployment failed');
  process.exitCode = 1;
});
