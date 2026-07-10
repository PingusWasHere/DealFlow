const mongoose = require('mongoose');
const env = require('../config/env');
const logger = require('../config/logger');

async function connectDatabase() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.mongoUri, {
    autoIndex: env.nodeEnv !== 'production',
    serverSelectionTimeoutMS: 10_000
  });
  logger.info({ database: mongoose.connection.name }, 'MongoDB connection established');
}

module.exports = { connectDatabase };
