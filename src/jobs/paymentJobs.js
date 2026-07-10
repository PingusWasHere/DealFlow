const cron = require('node-cron');
const PaymentSettings = require('../models/PaymentSettings');
const env = require('../config/env');
const logger = require('../config/logger');
const { scanConfiguredWallet } = require('../services/paymentService');

let scanRunning = false;

async function runPaymentScan(client) {
  if (scanRunning) return;
  scanRunning = true;
  try {
    const settingsList = await PaymentSettings.find({ enabled: true });
    for (const settings of settingsList) {
      try {
        await scanConfiguredWallet(client, settings);
      } catch (error) {
        logger.warn({ err: error, guildId: settings.guildId }, 'Automatic payment scan failed');
      }
    }
  } finally {
    scanRunning = false;
  }
}

function startPaymentJobs(client) {
  if (!env.evmRpcUrl) {
    logger.warn('EVM_RPC_URL is not configured; automatic payment scanning is disabled');
    return [];
  }
  return [
    cron.schedule(env.paymentScanCron, () => {
      runPaymentScan(client).catch((error) => logger.error({ err: error }, 'Payment scan job failed'));
    })
  ];
}

module.exports = { runPaymentScan, startPaymentJobs };

