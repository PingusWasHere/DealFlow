const {
  classifyPaymentAmount,
  createPaymentFingerprint,
  isTransactionHash,
  selectUniqueIntentForTransfer,
  transferMatchesIntent
} = require('../src/services/paymentMatching');

const wallet = '0x1111111111111111111111111111111111111111';
const payer = '0x2222222222222222222222222222222222222222';

function intent(overrides = {}) {
  return {
    receivingAddress: wallet,
    expectedSenderAddress: null,
    assetType: 'NATIVE',
    tokenAddress: null,
    expectedAmountAtomic: '25001',
    toleranceBps: 0,
    ...overrides
  };
}

function transfer(overrides = {}) {
  return {
    to: wallet,
    from: payer,
    assetType: 'NATIVE',
    tokenAddress: null,
    amountAtomic: '25001',
    ...overrides
  };
}

describe('automatic payment matching', () => {
  it('creates a deterministic atomic fingerprint', () => {
    const result = createPaymentFingerprint({
      baseAmountDisplay: '25',
      decimals: 3,
      sequence: 41,
      digits: 3
    });
    expect(result.baseAmountAtomic).toBe('25000');
    expect(result.fingerprintAtomic).toBe('42');
    expect(result.expectedAmountAtomic).toBe('25042');
    expect(result.expectedAmountDisplay).toBe('25.042');
  });

  it('classifies exact, underpaid, tolerated, and overpaid amounts', () => {
    expect(classifyPaymentAmount('10000', '10000', 0)).toBe('EXACT');
    expect(classifyPaymentAmount('9999', '10000', 0)).toBe('UNDERPAID');
    expect(classifyPaymentAmount('9950', '10000', 50)).toBe('EXACT');
    expect(classifyPaymentAmount('10001', '10000', 0)).toBe('OVERPAID');
  });

  it('matches only the correct wallet, asset, sender, and accepted amount', () => {
    expect(transferMatchesIntent(transfer(), intent())).toBe(true);
    expect(transferMatchesIntent(transfer({ to: payer }), intent())).toBe(false);
    expect(transferMatchesIntent(transfer(), intent({ expectedSenderAddress: wallet }))).toBe(false);
    expect(transferMatchesIntent(transfer({ amountAtomic: '25002' }), intent())).toBe(false);
  });

  it('requires one unique eligible intent for automatic assignment', () => {
    const first = intent();
    const second = intent({ expectedAmountAtomic: '26001' });
    expect(selectUniqueIntentForTransfer(transfer(), [first, second])).toBe(first);
    expect(selectUniqueIntentForTransfer(transfer(), [first, { ...first }])).toBeNull();
  });

  it('validates EVM transaction hash shape', () => {
    expect(isTransactionHash(`0x${'a'.repeat(64)}`)).toBe(true);
    expect(isTransactionHash('0x1234')).toBe(false);
  });
});
