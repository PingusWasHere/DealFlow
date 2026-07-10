const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextDisplayBuilder
} = require('discord.js');
const { COLORS, STATUS_LABELS, ORDER_STATUS } = require('../config/constants');
const { discordTimestamp, formatMoney, progressBar } = require('./format');

const MAX_TEXT_DISPLAY_LENGTH = 4000;

function text(content) {
  const safe = String(content || '—').slice(0, MAX_TEXT_DISPLAY_LENGTH);
  return new TextDisplayBuilder().setContent(safe);
}

function separator(large = false) {
  return new SeparatorBuilder()
    .setDivider(true)
    .setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

function buildCard({ accentColor = COLORS.PRIMARY, title, description, sections = [], media = [], files = [], actions = [], footer }) {
  const card = new ContainerBuilder().setAccentColor(accentColor);
  const header = [title ? `## ${title}` : null, description].filter(Boolean).join('\n');
  if (header) card.addTextDisplayComponents(text(header));

  for (const section of sections.filter(Boolean)) {
    card.addSeparatorComponents(separator());
    card.addTextDisplayComponents(text(section));
  }
  if (media.length) {
    card.addSeparatorComponents(separator());
    card.addMediaGalleryComponents(...media);
  }
  if (files.length) {
    card.addSeparatorComponents(separator());
    card.addFileComponents(...files);
  }
  if (actions.length) {
    card.addSeparatorComponents(separator());
    card.addActionRowComponents(...actions);
  }
  if (footer) {
    card.addTextDisplayComponents(text(`-# ${footer}`));
  }
  return card;
}

function componentV2Flags({ ephemeral = false, suppressNotifications = false } = {}) {
  let flags = MessageFlags.IsComponentsV2;
  if (ephemeral) flags |= MessageFlags.Ephemeral;
  if (suppressNotifications) flags |= MessageFlags.SuppressNotifications;
  return flags;
}

function v2Payload(components, options = {}) {
  return {
    components,
    flags: componentV2Flags(options),
    ...(options.files ? { files: options.files } : {}),
    ...(options.allowedMentions ? { allowedMentions: options.allowedMentions } : {})
  };
}

function v2EditPayload(components, options = {}) {
  return {
    content: null,
    embeds: [],
    components,
    flags: MessageFlags.IsComponentsV2,
    ...(options.files ? { files: options.files } : {}),
    ...(options.allowedMentions ? { allowedMentions: options.allowedMentions } : {})
  };
}

function deferEphemeral(interaction) {
  return interaction.deferReply({ flags: MessageFlags.Ephemeral });
}

async function respondV2(interaction, components, options = {}) {
  if (interaction.deferred) return interaction.editReply(v2EditPayload(components, options));
  if (interaction.replied) {
    return interaction.followUp(v2Payload(components, {
      ...options,
      ephemeral: Boolean(options.ephemeral && interaction.inGuild())
    }));
  }
  return interaction.reply(v2Payload(components, {
    ...options,
    ephemeral: Boolean(options.ephemeral && interaction.inGuild())
  }));
}

function buildNoticeComponents({ title, description, tone = 'info', details = [], actions = [] }) {
  const colors = {
    info: COLORS.PRIMARY,
    success: COLORS.SUCCESS,
    warning: COLORS.WARNING,
    danger: COLORS.DANGER,
    purple: COLORS.PURPLE
  };
  const icons = { info: 'ℹ️', success: '✅', warning: '⚠️', danger: '⛔', purple: '✦' };
  return [buildCard({
    accentColor: colors[tone] || COLORS.PRIMARY,
    title: `${icons[tone] || icons.info} ${title}`,
    description,
    sections: details,
    actions,
    footer: 'DealFlow • Discord Components V2 interface'
  })];
}

function getOrderHealth(order) {
  if (order.flowPulse?.calculatedAt) {
    const levels = {
      STABLE: { label: 'Stable', icon: '🟢', color: COLORS.SUCCESS },
      WATCH: { label: 'Watch', icon: '🟠', color: COLORS.WARNING },
      AT_RISK: { label: 'At risk', icon: '🔴', color: COLORS.DANGER },
      CRITICAL: { label: 'Critical', icon: '🛑', color: COLORS.DANGER }
    };
    const level = levels[order.flowPulse.level] || levels.WATCH;
    return {
      ...level,
      score: order.flowPulse.score,
      reason: order.flowPulse.factors?.[0]?.label || 'No immediate risk'
    };
  }
  if (order.status === ORDER_STATUS.DISPUTED) {
    return { label: 'Critical', icon: '🔴', reason: 'Active dispute', color: COLORS.DANGER, score: null };
  }
  if (order.deadline && order.deadline.getTime() < Date.now() && ![ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED].includes(order.status)) {
    return { label: 'Critical', icon: '🔴', reason: 'Deadline overdue', color: COLORS.DANGER, score: null };
  }
  if (!order.assignedStaffId) {
    return { label: 'Watch', icon: '🟠', reason: 'No staff assigned', color: COLORS.WARNING, score: null };
  }
  if (order.deadline) {
    const remainingHours = (order.deadline.getTime() - Date.now()) / 3_600_000;
    if (remainingHours <= 24 && order.progress < 80) {
      return { label: 'Watch', icon: '🟠', reason: 'Deadline approaching', color: COLORS.WARNING, score: null };
    }
  }
  return { label: 'Healthy', icon: '🟢', reason: 'No immediate risk', color: COLORS.SUCCESS, score: null };
}

function buildOrderActions(order, disabled = false) {
  const closed = [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED, ORDER_STATUS.DISPUTED].includes(order.status);
  const firstRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`order:status:${order.id}`).setLabel('Update status').setStyle(ButtonStyle.Primary).setDisabled(disabled || closed),
    new ButtonBuilder().setCustomId(`order:progress:${order.id}`).setLabel('Progress').setStyle(ButtonStyle.Secondary).setDisabled(disabled || closed),
    new ButtonBuilder().setCustomId(`order:note:${order.id}`).setLabel('Add note').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`dispute:open:${order.id}`).setLabel('Open dispute').setStyle(ButtonStyle.Danger).setDisabled(disabled || closed)
  );
  const secondRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`delivery:accept:${order.id}`).setLabel('Accept delivery').setStyle(ButtonStyle.Success).setDisabled(disabled || !order.deliveries.length || closed),
    new ButtonBuilder().setCustomId(`order:complete:${order.id}`).setLabel('Complete order').setStyle(ButtonStyle.Success).setDisabled(disabled || closed),
    new ButtonBuilder().setCustomId(`order:pulse:${order.id}`).setLabel('FlowPulse').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
  );
  return [firstRow, secondRow];
}

function buildOrderComponents(order, { includeActions = true } = {}) {
  const health = getOrderHealth(order);
  const accentColor = order.status === ORDER_STATUS.COMPLETED ? COLORS.SUCCESS : health.color;
  const details = [
    `**Customer** <@${order.customerId}>\n**Assigned staff** ${order.assignedStaffId ? `<@${order.assignedStaffId}>` : 'Unassigned'}\n**Product / service** ${order.productSnapshot.name}\n**Price** ${formatMoney(order.price.amount, order.price.currency)}`,
    `**Status** ${order.statusLabelOverride || STATUS_LABELS[order.status] || order.status.replaceAll('_', ' ')}\n**Payment** ${order.payment.status.replaceAll('_', ' ')}\n**Deadline** ${discordTimestamp(order.deadline, 'F')}\n**FlowPulse** ${health.icon} **${health.label}**${health.score === null ? '' : ` • ${health.score}/100`} — ${health.reason}`,
    `### Progress\n${progressBar(order.progress)}`
  ];
  if ((order.commerce?.subtotal || 0) > 0 || order.commerce?.couponCode) {
    details.push(`### Commerce\n**Subtotal** ${formatMoney(order.commerce.subtotal || order.price.amount, order.price.currency)}\n**Discount** −${formatMoney(order.commerce.discount || 0, order.price.currency)}\n**Tax** ${formatMoney(order.commerce.tax || 0, order.price.currency)}\n**Coupon** ${order.commerce.couponCode || 'None'}`);
  }
  if (order.milestones?.length || order.revisions?.length) {
    const paidMilestones = order.milestones?.filter((milestone) => ['PAID', 'APPROVED'].includes(milestone.status)).length || 0;
    const openRevisions = order.revisions?.filter((revision) => !['ACCEPTED', 'REJECTED'].includes(revision.status)).length || 0;
    details.push(`**Milestones** ${paidMilestones}/${order.milestones?.length || 0} paid or approved\n**Revisions** ${openRevisions} open / ${order.revisions?.length || 0} total`);
  }
  return [buildCard({
    accentColor,
    title: `📦 Order ${order.orderId}`,
    description: `> ${order.request.description}`,
    sections: details,
    actions: includeActions ? buildOrderActions(order) : [],
    footer: `Last updated ${discordTimestamp(order.updatedAt || new Date(), 'R')} • Every action is audited`
  })];
}

function pulseBar(score) {
  const safe = Math.max(0, Math.min(100, Number(score) || 0));
  const filled = Math.round(safe / 10);
  return `${'▓'.repeat(filled)}${'░'.repeat(10 - filled)} **${safe}/100**`;
}

function buildFlowPulseComponents(order, pulse = order.flowPulse, { actions = [] } = {}) {
  const colors = {
    STABLE: COLORS.SUCCESS,
    WATCH: COLORS.WARNING,
    AT_RISK: COLORS.DANGER,
    CRITICAL: COLORS.DANGER
  };
  const levelLabels = {
    STABLE: 'Stable',
    WATCH: 'Watch',
    AT_RISK: 'At risk',
    CRITICAL: 'Critical'
  };
  const trendLabels = {
    RISING: '↗ Rising',
    STABLE: '→ Stable',
    FALLING: '↘ Falling'
  };
  const factors = pulse.factors?.length
    ? pulse.factors.map((factor) => `**+${factor.points}** • ${factor.label}\n-# ${factor.evidence}`).join('\n')
    : 'No active risk factors.';
  const recommendations = pulse.recommendations?.length
    ? pulse.recommendations.map((recommendation, index) => `${index + 1}. ${recommendation.label}`).join('\n')
    : 'No urgent corrective action.';

  return [buildCard({
    accentColor: colors[pulse.level] || COLORS.PRIMARY,
    title: `◈ FlowPulse • ${order.orderId}`,
    description: `${pulseBar(pulse.score)}\n**Level** ${levelLabels[pulse.level] || pulse.level} • **Trend** ${trendLabels[pulse.trend] || pulse.trend} • **Confidence** ${pulse.confidence}%`,
    sections: [
      `### Explainable factors\n${factors}`,
      `### Recommended actions\n${recommendations}`
    ],
    actions,
    footer: `Deterministic and explainable algorithm • Calculated ${discordTimestamp(pulse.calculatedAt, 'R')}`
  })];
}

function buildStatusMenu(order) {
  const options = Object.entries(STATUS_LABELS)
    .filter(([value]) => value !== order.status)
    .slice(0, 25)
    .map(([value, label]) => ({ label, value }));
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`order:status_select:${order.id}`)
      .setPlaceholder('Choose the new status')
      .addOptions(options)
  );
}

function buildPassportComponents(passport, order, review = null) {
  const stars = review ? `${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}` : 'Review pending';
  const reviewText = review ? `### Verified review\n${stars}\n> ${review.comment}` : `### Verified review\n${stars}`;
  return [buildCard({
    accentColor: COLORS.PURPLE,
    title: '✦ Verified Deal Passport',
    description: 'Real completed transaction recorded by DealFlow.',
    sections: [
      `**Order** ${passport.publicOrderId}\n**Verification code** \`${passport.verificationCode}\`\n**Product** ${passport.productName}`,
      `**Customer** <@${passport.customerId}>\n**Seller** <@${passport.sellerId}>\n**Completed** ${discordTimestamp(passport.completedAt, 'F')}`,
      `**Payment** ${passport.paymentConfirmed ? '✅ Confirmed' : '⚪ Unconfirmed'}${passport.paymentStatus ? ` • ${passport.paymentStatus.replaceAll('_', ' ')}` : ''}\n**Refunded amount** ${passport.refundedAmount || 0}\n**Delivery** ${passport.deliveryConfirmed ? '✅ Accepted' : '⚪ Unconfirmed'}\n**Dispute result** ${passport.disputeResult || 'No resolved dispute'}\n**Integrity proof** ${passport.integrityStatus === false ? '⛔ Invalid' : passport.signature ? '🔐 Signed and valid' : '🔎 Hash verified'}`,
      reviewText
    ],
    footer: `Discord-native verification: /passport verify code:${passport.verificationCode} • Issued ${discordTimestamp(order.completedAt, 'R')}`
  })];
}

function buildReviewComponents({ order, passport, review }) {
  return [buildCard({
    accentColor: COLORS.SUCCESS,
    title: `✅ Verified review • ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}`,
    description: `> ${review.comment}`,
    sections: [
      `**Customer** <@${review.customerId}>\n**Staff** <@${review.staffId}>\n**Product** ${order.productSnapshot.name}`,
      `**Verified order** ${order.orderId}\n**Deal Passport** \`${passport.verificationCode}\``
    ],
    footer: 'This review comes from a real completed order. Staff members cannot create verified reviews.'
  })];
}

function shortenHash(value, start = 8, end = 6) {
  if (!value) return 'Not available';
  return value.length <= start + end + 3 ? value : `${value.slice(0, start)}…${value.slice(-end)}`;
}

function buildPaymentRequestComponents(intent, settings) {
  const actions = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`payment:declare:${intent.id}`)
      .setLabel('Submit transaction hash')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`payment:refresh:${intent.id}`)
      .setLabel('Refresh payment')
      .setStyle(ButtonStyle.Secondary)
  );
  return [buildCard({
    accentColor: COLORS.WARNING,
    title: `Payment request • ${intent.publicOrderId}`,
    description: 'Send the **exact amount** below. The amount fingerprint links the transfer to this order automatically.',
    sections: [
      `### Exact amount\n\`${intent.expectedAmountDisplay} ${intent.assetSymbol}\`\n-# Base: ${intent.baseAmountDisplay} ${intent.assetSymbol} • Fingerprint: ${intent.fingerprintAtomic} atomic units`,
      `### Receiving wallet\n\`${intent.receivingAddress}\`\n**Network** ${intent.networkName} • Chain ID ${intent.chainId}`,
      `**Required confirmations** ${settings.requiredConfirmations}\n**Expires** ${discordTimestamp(intent.expiresAt, 'R')}\n**Reference** \`${intent.reference}\``
    ],
    actions: [actions],
    footer: 'Only send the configured asset on the configured network. DealFlow never controls private keys.'
  })];
}

function buildPaymentStatusComponents(intent, settings) {
  const color = intent.status === 'CONFIRMED'
    ? COLORS.SUCCESS
    : ['FAILED', 'UNDERPAID', 'REVIEW_REQUIRED', 'EXPIRED', 'CANCELLED'].includes(intent.status)
      ? COLORS.DANGER
      : COLORS.WARNING;
  const actions = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`payment:refresh:${intent.id}`)
      .setLabel('Refresh payment')
      .setStyle(ButtonStyle.Secondary)
  );
  if (!intent.txHash && ['PENDING', 'DETECTED'].includes(intent.status)) {
    actions.addComponents(
      new ButtonBuilder()
        .setCustomId(`payment:declare:${intent.id}`)
        .setLabel('Submit transaction hash')
        .setStyle(ButtonStyle.Primary)
    );
  }
  if (intent.txHash && settings.explorerTransactionUrl) {
    actions.addComponents(
      new ButtonBuilder()
        .setLabel('Open transaction')
        .setStyle(ButtonStyle.Link)
        .setURL(settings.explorerTransactionUrl.replace('{hash}', intent.txHash))
    );
  }
  return [buildCard({
    accentColor: color,
    title: `Payment tracker • ${intent.publicOrderId}`,
    description: `**Status** ${intent.status}\n**Expected** ${intent.expectedAmountDisplay} ${intent.assetSymbol}\n**Detected** ${intent.detectedAmountDisplay ? `${intent.detectedAmountDisplay} ${intent.assetSymbol}` : 'Nothing yet'}`,
    sections: [
      `**Transaction** ${intent.txHash ? `\`${shortenHash(intent.txHash)}\`` : 'Not submitted'}\n**Confirmations** ${intent.confirmations}/${settings.requiredConfirmations}`,
      `**From** ${intent.detectedFrom ? `\`${shortenHash(intent.detectedFrom)}\`` : 'Unknown'}\n**To** \`${shortenHash(intent.receivingAddress)}\`\n**Expires** ${discordTimestamp(intent.expiresAt, 'R')}`
    ],
    actions: [actions],
    footer: 'Verification uses the configured EVM RPC endpoint and on-chain receipt data.'
  })];
}

function buildWalletTrackerComponents({ settings, snapshot, transactions = [], pendingCount = 0 }) {
  const transactionLines = transactions.length
    ? transactions.map((transaction) => `• \`${shortenHash(transaction.txHash)}\` • **${transaction.amountDisplay} ${transaction.assetSymbol}** • ${transaction.confirmations} confirmations`).join('\n')
    : 'No incoming transactions recorded.';
  return [buildCard({
    accentColor: COLORS.PRIMARY,
    title: `Wallet tracker • ${settings.networkName}`,
    description: `**Wallet** \`${settings.walletAddress}\`\n**Tracked asset** ${settings.assetSymbol} • **Mode** ${settings.assetType}`,
    sections: [
      `**Tracked balance** ${snapshot?.trackedBalanceDisplay ?? 'Unavailable'} ${settings.assetSymbol}\n**Native gas balance** ${snapshot?.nativeBalanceDisplay ?? 'Unavailable'}\n**Last block** ${snapshot?.blockNumber ?? settings.lastScannedBlock ?? 'Unknown'}`,
      `**Pending payment intents** ${pendingCount}\n**Required confirmations** ${settings.requiredConfirmations}\n**Automatic matching** ${settings.fingerprintEnabled ? 'Unique amount fingerprint' : 'Sender and amount only'}`,
      `### Recent incoming transfers\n${transactionLines}`
    ],
    footer: `Last snapshot ${snapshot ? discordTimestamp(snapshot.capturedAt, 'R') : 'not available'} • Read-only tracker`
  })];
}

module.exports = {
  buildCard,
  buildFlowPulseComponents,
  buildNoticeComponents,
  buildOrderActions,
  buildOrderComponents,
  buildPaymentRequestComponents,
  buildPaymentStatusComponents,
  buildPassportComponents,
  buildReviewComponents,
  buildStatusMenu,
  buildWalletTrackerComponents,
  componentV2Flags,
  deferEphemeral,
  getOrderHealth,
  separator,
  text,
  respondV2,
  v2EditPayload,
  v2Payload
};
