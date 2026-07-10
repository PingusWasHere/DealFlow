const { ChannelType, PermissionFlagsBits } = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const SupportArticle = require('../models/SupportArticle');
const SupportTicket = require('../models/SupportTicket');
const { COLORS } = require('../config/constants');
const { buildCard, v2Payload } = require('../utils/discordUi');
const { safeChannelName } = require('../utils/format');
const { recordAudit } = require('./auditService');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function upsertSupportArticle({ guildId, actorId, question, answer, tags }) {
  const article = await SupportArticle.findOneAndUpdate(
    { guildId, question },
    { $set: { answer, tags, active: true, updatedBy: actorId }, $setOnInsert: { createdBy: actorId } },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId, actorId, action: 'SUPPORT_ARTICLE_UPSERTED', after: { articleId: article._id, question } });
  return article;
}

async function searchSupportArticles(guildId, query) {
  const regex = new RegExp(escapeRegex(query), 'i');
  return SupportArticle.find({ guildId, active: true, $or: [{ question: regex }, { answer: regex }, { tags: regex }] }).limit(10);
}

function supportPermissions(guild, customerId, settings) {
  const entries = new Map([
    [guild.roles.everyone.id, { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] }],
    [customerId, { id: customerId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] }],
    [guild.members.me.id, { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels] }]
  ]);
  for (const roleId of [settings.staffRoleId, settings.managerRoleId].filter(Boolean)) {
    entries.set(roleId, { id: roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] });
  }
  return [...entries.values()];
}

async function createSupportTicket({ guild, settings, customerId, subject, details, priority }) {
  const activeCount = await SupportTicket.countDocuments({ guildId: guild.id, customerId, status: { $nin: ['RESOLVED', 'CLOSED'] } });
  if (activeCount >= 3) throw new Error('You already have three active support tickets.');
  const updated = await GuildSettings.findOneAndUpdate({ guildId: guild.id }, { $inc: { supportSequence: 1 } }, { new: true });
  const ticketId = `SUP-${String(updated.supportSequence).padStart(5, '0')}`;
  const channel = await guild.channels.create({
    name: safeChannelName(`support-${ticketId}-${subject}`),
    type: ChannelType.GuildText,
    parent: settings.orderCategoryId || undefined,
    topic: `DealFlow support ${ticketId} • Customer ${customerId}`,
    permissionOverwrites: supportPermissions(guild, customerId, settings),
    reason: `Creating support ticket ${ticketId}`
  });
  try {
    const slaHours = priority === 'URGENT' ? 1 : priority === 'HIGH' ? 4 : priority === 'LOW' ? 24 : 8;
    const ticket = await SupportTicket.create({ guildId: guild.id, ticketId, customerId, channelId: channel.id, subject, details, priority, firstResponseDueAt: new Date(Date.now() + slaHours * 3_600_000) });
    await channel.send(v2Payload([buildCard({
      accentColor: priority === 'URGENT' ? COLORS.DANGER : COLORS.PRIMARY,
      title: `Support ticket ${ticketId}`,
      description: `<@${customerId}>\n## ${subject}\n> ${details}`,
      sections: [`**Priority** ${priority}\n**First response target** <t:${Math.floor(ticket.firstResponseDueAt.getTime() / 1000)}:R>\n**Status** OPEN`],
      footer: 'Private Discord support channel • Staff actions remain auditable'
    })], { allowedMentions: { users: [customerId] } }));
    await recordAudit({ guildId: guild.id, actorId: customerId, action: 'SUPPORT_TICKET_CREATED', after: { ticketId, subject, priority } });
    return ticket;
  } catch (error) {
    await channel.delete('Rolling back support ticket creation').catch(() => null);
    throw error;
  }
}

async function closeSupportTicket({ ticket, actorId, resolution }) {
  if (['RESOLVED', 'CLOSED'].includes(ticket.status)) throw new Error('This support ticket is already closed.');
  ticket.status = 'RESOLVED';
  ticket.resolution = resolution;
  ticket.resolvedAt = new Date();
  ticket.closedBy = actorId;
  await ticket.save();
  await recordAudit({ guildId: ticket.guildId, actorId, action: 'SUPPORT_TICKET_RESOLVED', after: { ticketId: ticket.ticketId, resolution } });
  return ticket;
}

module.exports = { closeSupportTicket, createSupportTicket, searchSupportArticles, upsertSupportArticle };
