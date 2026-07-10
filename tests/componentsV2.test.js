const {
  ContainerBuilder,
  MediaGalleryBuilder,
  MessageFlags
} = require('discord.js');
const {
  buildCard,
  buildFlowPulseComponents,
  buildNoticeComponents,
  buildOrderComponents,
  buildPaymentRequestComponents,
  buildPaymentStatusComponents,
  buildPassportComponents,
  buildReviewComponents,
  buildWalletTrackerComponents,
  v2EditPayload,
  v2Payload
} = require('../src/utils/discordUi');

function order(overrides = {}) {
  return {
    id: '507f1f77bcf86cd799439011',
    orderId: 'DF-2048',
    customerId: '123456789012345678',
    assignedStaffId: '223456789012345678',
    productSnapshot: { name: 'Roblox Logo', category: 'Graphics' },
    request: { description: 'Create a premium Roblox logo.' },
    price: { amount: 25, currency: 'EUR' },
    payment: { status: 'PAYMENT_CONFIRMED' },
    status: 'IN_PRODUCTION',
    deadline: new Date(Date.now() + 72 * 3_600_000),
    progress: 60,
    deliveries: [],
    updatedAt: new Date(),
    ...overrides
  };
}

describe('Discord Components V2', () => {
  it('adds the V2 flag without content or embeds', () => {
    const payload = v2Payload(buildNoticeComponents({ title: 'Test', description: 'Message V2' }));
    expect(payload.flags & MessageFlags.IsComponentsV2).toBe(MessageFlags.IsComponentsV2);
    expect(payload).not.toHaveProperty('content');
    expect(payload).not.toHaveProperty('embeds');
  });

  it('builds the order panel inside a container', () => {
    const components = buildOrderComponents(order());
    expect(components[0]).toBeInstanceOf(ContainerBuilder);
    expect(components[0].toJSON().type).toBe(17);
  });

  it('explicitly clears legacy fields during an edit conversion', () => {
    const payload = v2EditPayload(buildNoticeComponents({ title: 'Conversion', description: 'V2' }));
    expect(payload.content).toBeNull();
    expect(payload.embeds).toEqual([]);
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
  });

  it('validates the Deal Passport, review, and delivery gallery', () => {
    const currentOrder = order({ status: 'COMPLETED' });
    const passport = {
      publicOrderId: currentOrder.orderId,
      verificationCode: 'DFP-AB12CD34',
      customerId: currentOrder.customerId,
      sellerId: currentOrder.assignedStaffId,
      productName: currentOrder.productSnapshot.name,
      completedAt: new Date(),
      paymentConfirmed: true,
      deliveryConfirmed: true
    };
    const review = {
      rating: 5,
      comment: 'Excellent work.',
      customerId: currentOrder.customerId,
      staffId: currentOrder.assignedStaffId
    };
    const gallery = new MediaGalleryBuilder().addItems((item) => item
      .setURL('https://cdn.discordapp.com/embed/avatars/0.png')
      .setDescription('Preview'));
    const deliveryCard = buildCard({ title: 'Delivery', description: 'Final version', media: [gallery] });

    expect(buildPassportComponents(passport, currentOrder, review)[0].toJSON().type).toBe(17);
    expect(buildReviewComponents({ order: currentOrder, passport, review })[0].toJSON().type).toBe(17);
    expect(deliveryCard.toJSON().components.some((component) => component.type === 12)).toBe(true);
  });

  it('builds an explainable FlowPulse report with Components V2', () => {
    const currentOrder = order();
    const pulse = {
      score: 72,
      level: 'AT_RISK',
      confidence: 90,
      trend: 'RISING',
      delta: 12,
      factors: [{ code: 'PACE_GAP', label: 'Progress below trajectory', points: 20, evidence: '40% gap.' }],
      recommendations: [{ code: 'UPDATE_PLAN', label: 'Request a progress update', priority: 90 }],
      calculatedAt: new Date()
    };
    const component = buildFlowPulseComponents(currentOrder, pulse)[0].toJSON();
    expect(component.type).toBe(17);
    expect(JSON.stringify(component)).toContain('72/100');
    expect(JSON.stringify(component)).toContain('Explainable factors');
  });

  it('builds payment request, status, and wallet tracker cards with Components V2', () => {
    const settings = {
      networkName: 'Ethereum',
      chainId: 1,
      walletAddress: '0x1111111111111111111111111111111111111111',
      assetType: 'ERC20',
      assetSymbol: 'USDC',
      requiredConfirmations: 3,
      fingerprintEnabled: true,
      explorerTransactionUrl: 'https://example.test/tx/{hash}',
      lastScannedBlock: 100
    };
    const paymentIntent = {
      id: '507f1f77bcf86cd799439012',
      publicOrderId: 'DF-2048',
      status: 'PENDING',
      expectedAmountDisplay: '25.000042',
      baseAmountDisplay: '25.0',
      fingerprintAtomic: '42',
      assetSymbol: 'USDC',
      receivingAddress: settings.walletAddress,
      networkName: settings.networkName,
      chainId: settings.chainId,
      reference: 'PAY-DF-2048-1-ABCD',
      expiresAt: new Date(Date.now() + 60_000),
      txHash: null,
      detectedAmountDisplay: null,
      confirmations: 0
    };
    const snapshot = {
      trackedBalanceDisplay: '125.5',
      nativeBalanceDisplay: '0.25',
      blockNumber: 100,
      capturedAt: new Date()
    };

    expect(buildPaymentRequestComponents(paymentIntent, settings)[0].toJSON().type).toBe(17);
    expect(buildPaymentStatusComponents(paymentIntent, settings)[0].toJSON().type).toBe(17);
    expect(buildWalletTrackerComponents({ settings, snapshot })[0].toJSON().type).toBe(17);
  });
});
