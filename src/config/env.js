const Joi = require('joi');
require('dotenv').config();

const schema = Joi.object({
  DISCORD_TOKEN: Joi.string().min(20).required(),
  CLIENT_ID: Joi.string().pattern(/^\d+$/).required(),
  MONGODB_URI: Joi.string().required(),
  GUILD_ID: Joi.string().pattern(/^\d+$/).allow('').optional(),
  LOG_LEVEL: Joi.string().valid('fatal', 'error', 'warn', 'info', 'debug', 'trace').default('info'),
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  TIMEZONE: Joi.string().default('Europe/Paris'),
  EVM_RPC_URL: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
  PAYMENT_SCAN_CRON: Joi.string().default('*/1 * * * *'),
  DATA_ENCRYPTION_KEY: Joi.string().min(32).allow('').optional(),
  PASSPORT_SIGNING_KEY: Joi.string().min(32).allow('').optional()
}).unknown(true);

const { value, error } = schema.validate(process.env, {
  abortEarly: false,
  stripUnknown: false
});

if (error) {
  throw new Error(`Invalid configuration: ${error.message}`);
}

module.exports = Object.freeze({
  discordToken: value.DISCORD_TOKEN,
  clientId: value.CLIENT_ID,
  mongoUri: value.MONGODB_URI,
  guildId: value.GUILD_ID || null,
  logLevel: value.LOG_LEVEL,
  nodeEnv: value.NODE_ENV,
  timezone: value.TIMEZONE,
  evmRpcUrl: value.EVM_RPC_URL || null,
  paymentScanCron: value.PAYMENT_SCAN_CRON,
  dataEncryptionKey: value.DATA_ENCRYPTION_KEY || null,
  passportSigningKey: value.PASSPORT_SIGNING_KEY || null
});
