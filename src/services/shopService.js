const { ChannelType, PermissionFlagsBits } = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const { recordAudit } = require('./auditService');

async function createPrivateManagementChannel(guild, managerRoleId) {
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: guild.members.me.id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    }
  ];
  if (managerRoleId) {
    overwrites.push({
      id: managerRoleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    });
  }
  return guild.channels.create({
    name: 'dealflow-management',
    type: ChannelType.GuildText,
    permissionOverwrites: overwrites,
    reason: 'Initial DealFlow configuration'
  });
}

async function setupShop({ guild, actorId, options }) {
  const orderCategory = options.orderCategory || await guild.channels.create({
    name: 'DEALFLOW • ORDERS',
    type: ChannelType.GuildCategory,
    reason: 'Initial DealFlow configuration'
  });
  const disputeCategory = options.disputeCategory || await guild.channels.create({
    name: 'DEALFLOW • DISPUTES',
    type: ChannelType.GuildCategory,
    reason: 'Initial DealFlow configuration'
  });
  const managementChannel = options.managementChannel || await createPrivateManagementChannel(guild, options.managerRole?.id);
  const reviewChannel = options.reviewChannel || await guild.channels.create({
    name: 'verified-reviews',
    type: ChannelType.GuildText,
    reason: 'Initial DealFlow configuration'
  });

  const settings = await GuildSettings.findOneAndUpdate(
    { guildId: guild.id },
    {
      $set: {
        shopName: options.shopName,
        terms: options.terms || undefined,
        orderCategoryId: orderCategory.id,
        disputeCategoryId: disputeCategory.id,
        managementChannelId: managementChannel.id,
        reviewChannelId: reviewChannel.id,
        staffRoleId: options.staffRole?.id,
        managerRoleId: options.managerRole?.id,
        moderatorRoleId: options.moderatorRole?.id
      },
      $setOnInsert: { orderSequence: 0 }
    },
    { new: true, upsert: true, runValidators: true }
  );

  await recordAudit({ guildId: guild.id, actorId, action: 'SHOP_CONFIGURED', after: settings.toObject() });
  return settings;
}

module.exports = { setupShop };
