const GuildSettings = require('../models/GuildSettings');
const SupportTicket = require('../models/SupportTicket');
const { COLORS } = require('../config/constants');
const { isManager } = require('../permissions/checks');
const { buildCard, buildNoticeComponents, deferEphemeral, respondV2, v2Payload } = require('../utils/discordUi');
const { closeSupportTicket, createSupportTicket, searchSupportArticles, upsertSupportArticle } = require('../services/supportService');
const { recordAudit } = require('../services/auditService');

async function handleSupportCommand(interaction, client) {
  if (!interaction.inGuild()) throw new Error('Support commands must be used in a Discord server.');
  const [settings, member] = await Promise.all([
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!settings) throw new Error('DealFlow is not configured.');
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'search') {
    const articles = await searchSupportArticles(interaction.guildId, interaction.options.getString('query', true));
    await respondV2(interaction, [buildCard({
      accentColor: COLORS.PRIMARY,
      title: 'Shop knowledge base',
      description: articles.length ? articles.map((article) => `### ${article.question}\n${article.answer}`).join('\n\n') : 'No matching support article was found.',
      footer: 'Use /support open if you still need help'
    })], { ephemeral: true });
    return;
  }
  if (subcommand === 'open') {
    await deferEphemeral(interaction);
    const ticket = await createSupportTicket({ guild: interaction.guild, settings, customerId: interaction.user.id, subject: interaction.options.getString('subject', true), details: interaction.options.getString('details', true), priority: interaction.options.getString('priority') || 'NORMAL' });
    await respondV2(interaction, buildNoticeComponents({ title: 'Support ticket opened', description: `Ticket **${ticket.ticketId}** is available in <#${ticket.channelId}>.`, tone: 'success' }));
    return;
  }
  if (!isManager(member, settings)) throw new Error('Manager access is required.');
  if (subcommand === 'article-add') {
    await deferEphemeral(interaction);
    const tags = (interaction.options.getString('tags') || '').split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 20);
    const article = await upsertSupportArticle({ guildId: interaction.guildId, actorId: interaction.user.id, question: interaction.options.getString('question', true), answer: interaction.options.getString('answer', true), tags });
    await respondV2(interaction, buildNoticeComponents({ title: 'Support article saved', description: `**${article.question}** is now searchable.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'list') {
    const tickets = await SupportTicket.find({ guildId: interaction.guildId, status: { $nin: ['RESOLVED', 'CLOSED'] } }).sort({ priority: -1, createdAt: 1 }).limit(25);
    await respondV2(interaction, [buildCard({ accentColor: COLORS.WARNING, title: 'Active support tickets', description: tickets.length ? tickets.map((ticket) => `• **${ticket.ticketId}** • ${ticket.priority} • ${ticket.status} • <@${ticket.customerId}> • <#${ticket.channelId}>`).join('\n') : 'No active support tickets.' })], { ephemeral: true });
    return;
  }
  await deferEphemeral(interaction);
  const ticket = await SupportTicket.findOne({ guildId: interaction.guildId, ticketId: interaction.options.getString('ticket_id', true).toUpperCase() });
  if (!ticket) throw new Error('Support ticket not found.');
  if (subcommand === 'respond') {
    ticket.firstResponseAt = ticket.firstResponseAt || new Date();
    ticket.assignedStaffId = interaction.user.id;
    ticket.status = 'WAITING_FOR_CUSTOMER';
    await ticket.save();
    await recordAudit({ guildId: ticket.guildId, actorId: interaction.user.id, action: 'SUPPORT_FIRST_RESPONSE_RECORDED', after: { ticketId: ticket.ticketId } });
    const channel = await client.channels.fetch(ticket.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      await channel.send(v2Payload(buildNoticeComponents({ title: 'Staff response', description: `<@${ticket.customerId}>\n${interaction.options.getString('message', true)}`, tone: 'info' }), { allowedMentions: { users: [ticket.customerId] } }));
    }
    await respondV2(interaction, buildNoticeComponents({ title: 'Response recorded', description: `The SLA timer for **${ticket.ticketId}** has been satisfied.`, tone: 'success' }));
    return;
  }
  await closeSupportTicket({ ticket, actorId: interaction.user.id, resolution: interaction.options.getString('resolution', true) });
  const channel = await client.channels.fetch(ticket.channelId).catch(() => null);
  if (channel?.isTextBased()) {
    await channel.send(v2Payload(buildNoticeComponents({ title: 'Support ticket resolved', description: ticket.resolution, tone: 'success' }), { suppressNotifications: true }));
    await channel.permissionOverwrites?.edit(ticket.customerId, { SendMessages: false }).catch(() => null);
    await channel.setName(`resolved-${ticket.ticketId.toLowerCase()}`).catch(() => null);
  }
  await respondV2(interaction, buildNoticeComponents({ title: 'Support ticket resolved', description: `**${ticket.ticketId}** was closed with an audit record.`, tone: 'success' }));
}

module.exports = { handleSupportCommand };
