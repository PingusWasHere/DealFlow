const { Client, Events, GatewayIntentBits } = require('discord.js');
const mongoose = require('mongoose');
const env = require('./config/env');
const logger = require('./config/logger');
const { connectDatabase } = require('./database/connect');
const { onInteractionCreate } = require('./events/interactionCreate');
const { onReady } = require('./events/ready');
const { startDeadlineJobs } = require('./jobs/deadlineJobs');
const { startReportJobs } = require('./jobs/reportJobs');
const { startFlowPulseJobs } = require('./jobs/flowPulseJobs');
const { startPaymentJobs } = require('./jobs/paymentJobs');
const { startSubscriptionJobs } = require('./jobs/subscriptionJobs');
const { startSupportJobs } = require('./jobs/supportJobs');
const { startInventoryJobs } = require('./jobs/inventoryJobs');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages]
});

const tasks = [];

client.once(Events.ClientReady, (readyClient) => {
  onReady(readyClient);
  tasks.push(
    ...startDeadlineJobs(readyClient),
    ...startReportJobs(readyClient),
    ...startFlowPulseJobs(readyClient),
    ...startPaymentJobs(readyClient),
    ...startSubscriptionJobs(readyClient),
    ...startSupportJobs(readyClient),
    ...startInventoryJobs(readyClient)
  );
});
client.on(Events.InteractionCreate, (interaction) => onInteractionCreate(interaction, client));
client.on(Events.Error, (error) => logger.error({ err: error }, 'Discord client error'));
client.on(Events.Warn, (warning) => logger.warn({ warning }, 'Discord warning'));

async function shutdown(signal) {
  logger.info({ signal }, 'Graceful DealFlow shutdown');
  for (const task of tasks) task.stop();
  client.destroy();
  await mongoose.disconnect().catch(() => null);
  process.exit(0);
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (error) => logger.error({ err: error }, 'Unhandled promise rejection'));
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'Uncaught exception');
  process.exit(1);
});

async function main() {
  await connectDatabase();
  await client.login(env.discordToken);
}

main().catch((error) => {
  logger.fatal({ err: error }, 'DealFlow failed to start');
  process.exitCode = 1;
});
