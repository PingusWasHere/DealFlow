const { Schema, model } = require('mongoose');

const guildSettingsSchema = new Schema({
  guildId: { type: String, required: true, unique: true, index: true },
  shopName: { type: String, required: true, trim: true, maxlength: 80 },
  terms: { type: String, default: 'The shop terms must be configured by an administrator.', maxlength: 4000 },
  locale: { type: String, default: 'en' },
  timezone: { type: String, default: 'Europe/Paris' },
  orderCategoryId: String,
  disputeCategoryId: String,
  panelChannelId: String,
  managementChannelId: String,
  reviewChannelId: String,
  staffRoleId: String,
  managerRoleId: String,
  moderatorRoleId: String,
  orderSequence: { type: Number, default: 0, min: 0 },
  supportSequence: { type: Number, default: 0, min: 0 },
  defaultMaxActiveOrders: { type: Number, default: 5, min: 1, max: 100 },
  reports: {
    dailyEnabled: { type: Boolean, default: true },
    weeklyEnabled: { type: Boolean, default: true }
  },
  remindersHours: { type: [Number], default: [24, 6, 1] },
  customStatuses: [{
    key: { type: String, required: true, maxlength: 32 },
    label: { type: String, required: true, maxlength: 80 },
    notifyCustomer: { type: Boolean, default: true }
  }]
}, { timestamps: true });

module.exports = model('GuildSettings', guildSettingsSchema);
