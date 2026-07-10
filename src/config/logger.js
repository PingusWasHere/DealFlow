const pino = require('pino');
const env = require('./env');

const transport = env.nodeEnv === 'development'
  ? pino.transport({ target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } })
  : undefined;

module.exports = pino({ level: env.logLevel }, transport);

