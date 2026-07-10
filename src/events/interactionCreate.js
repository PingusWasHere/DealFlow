const logger = require('../config/logger');
const { consume } = require('../utils/rateLimiter');
const { buildNoticeComponents, respondV2 } = require('../utils/discordUi');
const { handleCommand } = require('../interactions/commandHandler');
const { handleButton } = require('../interactions/buttonHandler');
const { handleSelectMenu } = require('../interactions/selectMenuHandler');
const { handleModal } = require('../interactions/modalHandler');

const processed = new Set();

async function sendError(interaction, error) {
  const components = buildNoticeComponents({
    title: 'Action unavailable',
    description: error.message || 'An internal error occurred.',
    tone: 'danger'
  });
  return respondV2(interaction, components, { ephemeral: interaction.inGuild() }).catch(() => null);
}

async function onInteractionCreate(interaction, client) {
  if (processed.has(interaction.id)) return;
  processed.add(interaction.id);
  setTimeout(() => processed.delete(interaction.id), 60_000).unref();

  const rateKey = `${interaction.guildId || 'dm'}:${interaction.user.id}`;
  if (!consume(rateKey)) {
    await sendError(interaction, new Error('Too many actions in a short period. Try again in a few seconds.'));
    return;
  }

  try {
    if (interaction.isChatInputCommand()) await handleCommand(interaction, client);
    else if (interaction.isButton()) await handleButton(interaction, client);
    else if (interaction.isStringSelectMenu()) await handleSelectMenu(interaction, client);
    else if (interaction.isModalSubmit()) await handleModal(interaction, client);
  } catch (error) {
    logger.error({ err: error, interactionId: interaction.id, customId: interaction.customId, command: interaction.commandName }, 'DealFlow interaction failed');
    await sendError(interaction, error);
  }
}

module.exports = { onInteractionCreate };
