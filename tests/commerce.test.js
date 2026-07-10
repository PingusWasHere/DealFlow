const { ContainerBuilder, FileBuilder } = require('discord.js');
const { calculateTotals } = require('../src/services/commerceService');
const { calculateTrustGraph } = require('../src/services/customerService');
const { buildQuoteComponents, buildCustomerProfileComponents } = require('../src/utils/commerceUi');
const { buildCard } = require('../src/utils/discordUi');
const { toCsv } = require('../src/services/exportService');

describe('commerce pricing engine', () => {
  it('applies percentage discounts before tax', () => {
    const result = calculateTotals({
      subtotal: 100,
      coupon: { type: 'PERCENT', value: 10 },
      taxBps: 2000
    });
    expect(result).toEqual({ subtotal: 100, discount: 10, tax: 18, total: 108, taxBps: 2000 });
  });

  it('never allows a fixed discount to produce a negative total', () => {
    const result = calculateTotals({ subtotal: 25, coupon: { type: 'FIXED', value: 100 }, taxBps: 0 });
    expect(result.discount).toBe(25);
    expect(result.total).toBe(0);
  });
});

describe('TrustGraph', () => {
  it('rewards completed history and explains negative events', () => {
    const result = calculateTrustGraph({
      totalOrders: 8,
      completedOrders: 7,
      cancelledOrders: 1,
      disputedOrders: 1,
      confirmedSpend: 750,
      averageRatingGiven: 4.5
    });
    expect(result.score).toBeGreaterThanOrEqual(50);
    expect(result.confidence).toBe(100);
    expect(result.factors.map((factor) => factor.code)).toContain('DISPUTES');
  });
});

describe('commerce Components V2', () => {
  it('builds quote and customer cards as V2 containers', () => {
    const quote = {
      id: '507f1f77bcf86cd799439011',
      quoteId: 'Q-00001',
      publicOrderId: 'DF-0001',
      version: 1,
      status: 'SENT',
      currency: 'EUR',
      lines: [{ label: 'Logo design', quantity: 1, unitPrice: 100 }],
      subtotal: 100,
      discount: 10,
      tax: 18,
      total: 108,
      revisionLimit: 2,
      couponCode: 'WELCOME',
      terms: 'Two revisions are included.',
      validUntil: new Date(Date.now() + 86_400_000)
    };
    const profile = {
      userId: '123456789012345678',
      loyaltyTier: 'Gold',
      loyaltyPoints: 1800,
      stats: { totalOrders: 8, completedOrders: 7, cancelledOrders: 1, disputedOrders: 0, confirmedSpend: 750, averageRatingGiven: 4.5 },
      trustGraph: { score: 88, level: 'TRUSTED', confidence: 100, factors: [] }
    };
    expect(buildQuoteComponents(quote)[0]).toBeInstanceOf(ContainerBuilder);
    expect(buildCustomerProfileComponents(profile)[0]).toBeInstanceOf(ContainerBuilder);
  });

  it('exposes downloadable CSV files through a V2 File component', () => {
    const file = new FileBuilder().setURL('attachment://report.csv');
    const json = buildCard({ title: 'Export', description: 'Ready', files: [file] }).toJSON();
    expect(json.components.some((component) => component.type === 13)).toBe(true);
  });
});

describe('CSV export', () => {
  it('escapes commas and quotes', () => {
    const csv = toCsv(['name', 'value'], [{ name: 'Logo, premium', value: 'A "quoted" value' }]);
    expect(csv).toContain('"Logo, premium"');
    expect(csv).toContain('"A ""quoted"" value"');
  });
});
