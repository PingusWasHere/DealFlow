const crypto = require('node:crypto');
const PaymentIntent = require('../models/PaymentIntent');
const PaymentSettings = require('../models/PaymentSettings');
const WalletSnapshot = require('../models/WalletSnapshot');
const WalletTransaction = require('../models/WalletTransaction');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const { ORDER_STATUS, PAYMENT_STATUS } = require('../config/constants');
const {
  buildNoticeComponents,
  buildPaymentRequestComponents,
  v2Payload
} = require('../utils/discordUi');
const {
  classifyPaymentAmount,
  createPaymentFingerprint,
  isTransactionHash,
  normaliseAddress,
  selectUniqueIntentForTransfer
} = require('./paymentMatching');
const {
  getPaymentProvider,
  getWalletBalances,
  inspectTransaction,
  scanIncomingTransfers
} = require('./paymentProvider');
const { recordAudit } = require('./auditService');
const { updateOrderMessage } = require('./orderService');
const { recordConversionEvent } = require('./conversionService');
const { awardOrderLoyalty, syncCustomerProfile } = require('./customerService');
const { settleAffiliateForOrder } = require('./growthService');

const ACTIVE_INTENT_STATUSES = ['PENDING', 'DETECTED', 'CONFIRMING'];

function transactionTargetsIntent(transfer, intent) {
  if (normaliseAddress(transfer.to) !== normaliseAddress(intent.receivingAddress)) return false;
  if (intent.expectedSenderAddress
    && normaliseAddress(transfer.from) !== normaliseAddress(intent.expectedSenderAddress)) return false;
  if (transfer.assetType !== intent.assetType) return false;
  if (intent.assetType === 'ERC20'
    && normaliseAddress(transfer.tokenAddress) !== normaliseAddress(intent.tokenAddress)) return false;
  return true;
}

function closestTransfer(transfers, intent) {
  const expected = BigInt(intent.expectedAmountAtomic);
  return transfers
    .filter((transfer) => transactionTargetsIntent(transfer, intent))
    .sort((left, right) => {
      const leftDifference = left.amountAtomic > expected
        ? BigInt(left.amountAtomic) - expected
        : expected - BigInt(left.amountAtomic);
      const rightDifference = BigInt(right.amountAtomic) > expected
        ? BigInt(right.amountAtomic) - expected
        : expected - BigInt(right.amountAtomic);
      return leftDifference < rightDifference ? -1 : leftDifference > rightDifference ? 1 : 0;
    })[0] || null;
}

async function configurePaymentSettings({ guildId, actorId, input }) {
  const walletAddress = normaliseAddress(input.walletAddress);
  if (input.assetType === 'ERC20' && !input.tokenAddress) {
    throw new Error('A token contract address is required for ERC-20 payments.');
  }
  const tokenAddress = input.assetType === 'ERC20' ? normaliseAddress(input.tokenAddress) : null;
  if (input.explorerTransactionUrl && !input.explorerTransactionUrl.includes('{hash}')) {
    throw new Error('The explorer URL must contain the {hash} placeholder.');
  }
  const provisional = {
    chainId: input.chainId,
    walletAddress,
    tokenAddress,
    assetType: input.assetType,
    assetSymbol: input.assetSymbol.toUpperCase(),
    assetDecimals: input.assetDecimals
  };
  const provider = await getPaymentProvider(provisional);
  const currentBlock = await provider.getBlockNumber();
  const settings = await PaymentSettings.findOneAndUpdate(
    { guildId },
    {
      $set: {
        enabled: true,
        networkName: input.networkName,
        chainId: input.chainId,
        walletAddress,
        assetType: input.assetType,
        assetSymbol: input.assetSymbol.toUpperCase(),
        assetDecimals: input.assetDecimals,
        tokenAddress,
        requiredConfirmations: input.requiredConfirmations,
        fingerprintEnabled: input.fingerprintEnabled,
        fingerprintDigits: input.fingerprintDigits,
        underpaymentToleranceBps: input.underpaymentToleranceBps,
        scanBlockBatch: input.scanBlockBatch,
        explorerTransactionUrl: input.explorerTransactionUrl || null,
        lastScannedBlock: currentBlock
      },
      $setOnInsert: { intentSequence: 0 }
    },
    { new: true, upsert: true, runValidators: true }
  );
  await PaymentIntent.updateMany(
    { guildId, status: { $in: ACTIVE_INTENT_STATUSES } },
    { $set: { status: 'CANCELLED' } }
  );
  await recordAudit({
    guildId,
    actorId,
    action: 'AUTOMATIC_PAYMENT_CONFIGURED',
    after: {
      networkName: settings.networkName,
      chainId: settings.chainId,
      walletAddress: settings.walletAddress,
      assetType: settings.assetType,
      assetSymbol: settings.assetSymbol,
      tokenAddress: settings.tokenAddress,
      requiredConfirmations: settings.requiredConfirmations
    }
  });
  const snapshot = await captureWalletSnapshot(settings, { force: true });
  return { settings, snapshot };
}

async function nextFingerprint(settings, baseAmountDisplay) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const updated = await PaymentSettings.findOneAndUpdate(
      { _id: settings._id },
      { $inc: { intentSequence: 1 } },
      { new: true }
    );
    const fingerprint = createPaymentFingerprint({
      baseAmountDisplay,
      decimals: updated.assetDecimals,
      sequence: updated.intentSequence,
      digits: updated.fingerprintDigits,
      enabled: updated.fingerprintEnabled
    });
    const collision = await PaymentIntent.exists({
      guildId: updated.guildId,
      expectedAmountAtomic: fingerprint.expectedAmountAtomic,
      status: { $in: ACTIVE_INTENT_STATUSES }
    });
    if (!collision) return { settings: updated, fingerprint };
  }
  throw new Error('Unable to generate a unique payment fingerprint. Try again later.');
}

async function createPaymentIntent({ client, order, actorId, amountDisplay, expectedSenderAddress = null, expiresMinutes = 60 }) {
  let settings = await PaymentSettings.findOne({ guildId: order.guildId, enabled: true });
  if (!settings) throw new Error('Automatic payments are not configured for this server.');
  const senderAddress = expectedSenderAddress ? normaliseAddress(expectedSenderAddress) : null;

  await PaymentIntent.updateMany(
    { guildId: order.guildId, orderId: order._id, status: { $in: ACTIVE_INTENT_STATUSES } },
    { $set: { status: 'CANCELLED' } }
  );

  const generated = await nextFingerprint(settings, amountDisplay);
  settings = generated.settings;
  const expiresAt = new Date(Date.now() + Math.max(5, Math.min(10_080, expiresMinutes)) * 60_000);
  const reference = `PAY-${order.orderId}-${settings.intentSequence.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const intent = await PaymentIntent.create({
    guildId: order.guildId,
    orderId: order._id,
    publicOrderId: order.orderId,
    reference,
    networkName: settings.networkName,
    chainId: settings.chainId,
    assetType: settings.assetType,
    assetSymbol: settings.assetSymbol,
    assetDecimals: settings.assetDecimals,
    tokenAddress: settings.tokenAddress,
    receivingAddress: settings.walletAddress,
    expectedSenderAddress: senderAddress,
    ...generated.fingerprint,
    toleranceBps: settings.underpaymentToleranceBps,
    expiresAt,
    createdBy: actorId
  });

  const previousStatus = order.status;
  order.payment.status = PAYMENT_STATUS.WAITING_FOR_PAYMENT;
  order.payment.method = `${settings.networkName} ${settings.assetSymbol}`;
  order.payment.transactionReference = reference;
  order.payment.paymentIntentId = intent._id;
  order.payment.networkName = settings.networkName;
  order.payment.assetSymbol = settings.assetSymbol;
  order.payment.amountAtomic = intent.expectedAmountAtomic;
  order.payment.confirmations = 0;
  if (![ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED, ORDER_STATUS.DISPUTED].includes(order.status)) {
    order.status = ORDER_STATUS.WAITING_FOR_PAYMENT;
    order.statusHistory.push({ from: previousStatus, to: order.status, actorId, reason: 'Automatic payment requested' });
  }
  await order.save();

  await recordAudit({
    guildId: order.guildId,
    order,
    actorId,
    action: 'PAYMENT_INTENT_CREATED',
    after: {
      reference,
      expectedAmount: intent.expectedAmountDisplay,
      asset: intent.assetSymbol,
      expiresAt
    }
  });
  await updateOrderMessage(client, order);

  const channel = await client.channels.fetch(order.channelId).catch(() => null);
  if (channel?.isTextBased()) {
    await channel.send(v2Payload(buildPaymentRequestComponents(intent, settings), {
      allowedMentions: { users: [order.customerId] }
    }));
  }
  await recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, type: 'PAYMENT_REQUESTED', value: Number(amountDisplay), currency: settings.assetSymbol }).catch(() => null);
  return { intent, settings };
}

async function storeWalletTransaction(settings, transfer, confirmations, paymentIntentId = null) {
  const linkUpdate = paymentIntentId
    ? { paymentIntentId, matchedAt: new Date() }
    : {};
  return WalletTransaction.findOneAndUpdate(
    {
      guildId: settings.guildId,
      chainId: settings.chainId,
      txHash: transfer.txHash.toLowerCase(),
      logIndex: transfer.logIndex
    },
    {
      $set: {
        networkName: settings.networkName,
        chainId: settings.chainId,
        assetType: transfer.assetType,
        assetSymbol: settings.assetSymbol,
        tokenAddress: transfer.tokenAddress,
        from: transfer.from,
        to: transfer.to,
        amountAtomic: transfer.amountAtomic,
        amountDisplay: transfer.amountDisplay,
        blockNumber: transfer.blockNumber,
        blockHash: transfer.blockHash,
        confirmations,
        receiptStatus: transfer.receiptStatus,
        ...linkUpdate,
        lastCheckedAt: new Date()
      },
      $setOnInsert: { firstSeenAt: new Date() }
    },
    { new: true, upsert: true, runValidators: true }
  );
}

async function confirmPaymentIntent({ client, intent, settings, transfer, confirmations, actorId }) {
  const alreadyConfirmed = intent.status === 'CONFIRMED';
  intent.status = 'CONFIRMED';
  intent.confirmations = confirmations;
  intent.confirmedAt = intent.confirmedAt || new Date();
  await intent.save();

  const order = await Order.findById(intent.orderId);
  if (!order) throw new Error('The order linked to this payment no longer exists.');
  const previousOrderStatus = order.status;
  order.payment.status = PAYMENT_STATUS.PAYMENT_CONFIRMED;
  order.payment.txHash = transfer.txHash;
  order.payment.confirmations = confirmations;
  order.payment.payerAddress = transfer.from;
  order.payment.detectedAt = intent.detectedAt;
  order.payment.confirmedAt = intent.confirmedAt;
  order.payment.confirmedBy = actorId;
  if (order.status === ORDER_STATUS.WAITING_FOR_PAYMENT) {
    order.status = ORDER_STATUS.PAYMENT_CONFIRMED;
    order.statusHistory.push({
      from: previousOrderStatus,
      to: order.status,
      actorId,
      reason: `On-chain payment confirmed with ${confirmations} confirmations`
    });
  }
  if (intent.milestoneId) {
    const milestone = order.milestones.id(intent.milestoneId);
    if (milestone) {
      milestone.status = 'PAID';
      milestone.paidAt = new Date();
      milestone.paymentIntentId = intent._id;
    }
  }
  await order.save();
  await Invoice.updateMany({ orderId: order._id, status: 'ISSUED' }, { $set: { status: 'PAID', paymentReference: transfer.txHash } });
  await WalletTransaction.updateOne(
    {
      guildId: settings.guildId,
      chainId: settings.chainId,
      txHash: transfer.txHash.toLowerCase(),
      logIndex: transfer.logIndex
    },
    { $set: { paymentIntentId: intent._id, matchedAt: new Date(), confirmations } }
  );
  await updateOrderMessage(client, order);

  if (!alreadyConfirmed) {
    await recordAudit({
      guildId: order.guildId,
      order,
      actorId,
      action: 'PAYMENT_AUTOMATICALLY_CONFIRMED',
      after: {
        txHash: transfer.txHash,
        amount: transfer.amountDisplay,
        asset: settings.assetSymbol,
        confirmations
      }
    });
    const channel = await client.channels.fetch(order.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      await channel.send(v2Payload(buildNoticeComponents({
        title: 'On-chain payment confirmed',
        description: `Payment for **${order.orderId}** was verified automatically.`,
        tone: 'success',
        details: [
          `**Amount** ${transfer.amountDisplay} ${settings.assetSymbol}\n**Confirmations** ${confirmations}/${settings.requiredConfirmations}\n**Transaction** \`${transfer.txHash}\``
        ]
      }), { suppressNotifications: true }));
    }
  }
  if (!alreadyConfirmed) {
    await recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, campaignCode: order.commerce?.campaignCode, affiliateCode: order.commerce?.affiliateCode, type: 'PAYMENT_CONFIRMED', value: order.price.amount, currency: order.price.currency }).catch(() => null);
    await awardOrderLoyalty(order, actorId).catch(() => null);
    await settleAffiliateForOrder(order).catch(() => null);
    await syncCustomerProfile(order.guildId, order.customerId).catch(() => null);
  }
  return order;
}

async function verifyPaymentIntent({ client, intent, txHash, actorId }) {
  const settings = await PaymentSettings.findOne({ guildId: intent.guildId });
  if (!settings) throw new Error('Payment settings are missing for this server.');
  if (!isTransactionHash(txHash)) throw new Error('The transaction hash is invalid.');
  const normalizedHash = txHash.toLowerCase();

  const duplicate = await WalletTransaction.findOne({
    guildId: intent.guildId,
    chainId: intent.chainId,
    txHash: normalizedHash,
    paymentIntentId: { $ne: null }
  });
  if (duplicate && String(duplicate.paymentIntentId) !== String(intent._id)) {
    throw new Error('This transaction is already linked to another payment intent.');
  }

  const inspection = await inspectTransaction(settings, normalizedHash);
  intent.txHash = normalizedHash;
  if (inspection.state === 'UNKNOWN' || inspection.state === 'PENDING') {
    intent.status = 'DETECTED';
    intent.confirmations = 0;
    await intent.save();
    return { intent, settings, state: inspection.state };
  }
  if (inspection.state === 'REVERTED') {
    intent.status = 'FAILED';
    await intent.save();
    return { intent, settings, state: 'REVERTED' };
  }

  const transfer = closestTransfer(inspection.transfers, intent);
  if (!transfer) {
    throw new Error('The transaction does not transfer the configured asset to the configured wallet.');
  }
  await storeWalletTransaction(settings, transfer, inspection.confirmations, intent._id);
  const amountClassification = classifyPaymentAmount(
    transfer.amountAtomic,
    intent.expectedAmountAtomic,
    intent.toleranceBps
  );
  intent.detectedFrom = transfer.from;
  intent.detectedTo = transfer.to;
  intent.detectedAmountAtomic = transfer.amountAtomic;
  intent.detectedAmountDisplay = transfer.amountDisplay;
  intent.blockNumber = transfer.blockNumber;
  intent.blockHash = transfer.blockHash;
  intent.confirmations = inspection.confirmations;
  intent.detectedAt = intent.detectedAt || new Date();

  if (amountClassification === 'UNDERPAID') {
    intent.status = 'UNDERPAID';
    await intent.save();
    return { intent, settings, state: 'UNDERPAID', transfer };
  }
  if (amountClassification === 'OVERPAID') {
    intent.status = 'REVIEW_REQUIRED';
    await intent.save();
    return { intent, settings, state: 'REVIEW_REQUIRED', transfer };
  }
  if (inspection.confirmations < settings.requiredConfirmations) {
    intent.status = 'CONFIRMING';
    await intent.save();
    return { intent, settings, state: 'CONFIRMING', transfer };
  }

  await intent.save();
  await confirmPaymentIntent({ client, intent, settings, transfer, confirmations: inspection.confirmations, actorId });
  return { intent, settings, state: 'CONFIRMED', transfer };
}

async function captureWalletSnapshot(settings, { force = false } = {}) {
  const latest = await WalletSnapshot.findOne({ guildId: settings.guildId }).sort({ capturedAt: -1 });
  if (!force && latest && Date.now() - latest.capturedAt.getTime() < 15 * 60_000) return latest;
  const balances = await getWalletBalances(settings);
  return WalletSnapshot.create({
    guildId: settings.guildId,
    networkName: settings.networkName,
    chainId: settings.chainId,
    walletAddress: settings.walletAddress,
    assetSymbol: settings.assetSymbol,
    ...balances
  });
}

async function scanConfiguredWallet(client, settings) {
  const provider = await getPaymentProvider(settings);
  const currentBlock = await provider.getBlockNumber();
  const fromBlock = settings.lastScannedBlock === null
    ? currentBlock
    : settings.lastScannedBlock + 1;
  const toBlock = Math.min(currentBlock, fromBlock + settings.scanBlockBatch - 1);

  if (fromBlock <= toBlock) {
    const transfers = await scanIncomingTransfers(settings, fromBlock, toBlock);
    const pendingIntents = await PaymentIntent.find({
      guildId: settings.guildId,
      status: { $in: ACTIVE_INTENT_STATUSES },
      expiresAt: { $gt: new Date() }
    });
    for (const transfer of transfers) {
      const confirmations = Math.max(0, currentBlock - transfer.blockNumber + 1);
      const matchedIntent = selectUniqueIntentForTransfer(transfer, pendingIntents);
      await storeWalletTransaction(settings, transfer, confirmations, matchedIntent?._id || null);
      if (matchedIntent) {
        await verifyPaymentIntent({
          client,
          intent: matchedIntent,
          txHash: transfer.txHash,
          actorId: client.user.id
        });
      }
    }
    settings.lastScannedBlock = toBlock;
    await settings.save();
  }

  const confirming = await PaymentIntent.find({
    guildId: settings.guildId,
    status: { $in: ['DETECTED', 'CONFIRMING'] },
    txHash: { $ne: null }
  }).limit(100);
  for (const intent of confirming) {
    await verifyPaymentIntent({ client, intent, txHash: intent.txHash, actorId: client.user.id });
  }
  const recentlyConfirmed = await PaymentIntent.find({
    guildId: settings.guildId,
    status: 'CONFIRMED',
    txHash: { $ne: null },
    confirmedAt: { $gte: new Date(Date.now() - 48 * 3_600_000) }
  }).limit(100);
  for (const intent of recentlyConfirmed) {
    const inspection = await inspectTransaction(settings, intent.txHash);
    const transfer = inspection.state === 'MINED' ? closestTransfer(inspection.transfers, intent) : null;
    const anomaly = !transfer
      || inspection.state !== 'MINED'
      || (intent.blockHash && transfer.blockHash !== intent.blockHash);
    intent.lastIntegrityCheckAt = new Date();
    if (anomaly) intent.integrityMisses += 1;
    else {
      intent.integrityMisses = 0;
      intent.confirmations = inspection.confirmations;
    }
    if (intent.integrityMisses >= 2) {
      intent.status = 'REVIEW_REQUIRED';
      const order = await Order.findById(intent.orderId);
      if (order) {
        order.payment.status = PAYMENT_STATUS.PAYMENT_DECLARED;
        order.payment.confirmations = inspection.confirmations || 0;
        await order.save();
        await Invoice.updateMany({ orderId: order._id, status: 'PAID' }, { $set: { status: 'ISSUED' } });
        await updateOrderMessage(client, order);
        const channel = await client.channels.fetch(order.channelId).catch(() => null);
        if (channel?.isTextBased()) {
          await channel.send(v2Payload(buildNoticeComponents({
            title: 'Payment integrity review required',
            description: `The previously confirmed transaction for **${order.orderId}** could not be verified twice in succession.`,
            tone: 'danger',
            details: [`**Transaction** \`${intent.txHash}\`\n**Previous block** \`${intent.blockHash || 'Unknown'}\`\n**Current state** ${inspection.state}`]
          }), { suppressNotifications: false }));
        }
        await recordAudit({ guildId: order.guildId, order, actorId: client.user.id, action: 'PAYMENT_INTEGRITY_REVIEW_REQUIRED', after: { txHash: intent.txHash, state: inspection.state } });
      }
    }
    await intent.save();
  }
  await PaymentIntent.updateMany(
    { guildId: settings.guildId, status: { $in: ['PENDING', 'DETECTED'] }, expiresAt: { $lte: new Date() } },
    { $set: { status: 'EXPIRED' } }
  );
  await captureWalletSnapshot(settings);
}

async function getWalletOverview(guildId, { refresh = false } = {}) {
  const settings = await PaymentSettings.findOne({ guildId });
  if (!settings) throw new Error('Automatic payments are not configured for this server.');
  const snapshot = refresh
    ? await captureWalletSnapshot(settings, { force: true })
    : await WalletSnapshot.findOne({ guildId }).sort({ capturedAt: -1 });
  const [transactions, pendingCount] = await Promise.all([
    WalletTransaction.find({ guildId, chainId: settings.chainId }).sort({ blockNumber: -1 }).limit(8).lean(),
    PaymentIntent.countDocuments({ guildId, chainId: settings.chainId, status: { $in: ACTIVE_INTENT_STATUSES } })
  ]);
  return { settings, snapshot, transactions, pendingCount };
}

async function getLatestIntentForOrder(orderId) {
  return PaymentIntent.findOne({ orderId }).sort({ createdAt: -1 });
}

module.exports = {
  ACTIVE_INTENT_STATUSES,
  captureWalletSnapshot,
  configurePaymentSettings,
  createPaymentIntent,
  getLatestIntentForOrder,
  getWalletOverview,
  scanConfiguredWallet,
  verifyPaymentIntent
};
