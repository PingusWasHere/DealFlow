process.env.DISCORD_TOKEN = process.env.DISCORD_TOKEN || '123456789012345678901234567890';
process.env.CLIENT_ID = process.env.CLIENT_ID || '123456789012345678';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/dealflow-test';
process.env.DATA_ENCRYPTION_KEY = 'inventory-test-key-1234567890-abcdef';
process.env.PASSPORT_SIGNING_KEY = 'passport-test-key-1234567890-abcdef';

const { decryptSecret, encryptSecret } = require('../src/services/inventoryService');
const { signPassport, verifyPassportIntegrity } = require('../src/services/passportService');

describe('encrypted digital inventory', () => {
  it('round-trips a license value with authenticated encryption', () => {
    const encrypted = encryptSecret('LICENSE-SECRET-123');
    expect(encrypted.encryptedValue).not.toContain('LICENSE-SECRET-123');
    expect(decryptSecret(encrypted)).toBe('LICENSE-SECRET-123');
  });

  it('rejects modified ciphertext', () => {
    const encrypted = encryptSecret('LICENSE-SECRET-456');
    encrypted.authTag = Buffer.alloc(16).toString('base64');
    expect(() => decryptSecret(encrypted)).toThrow();
  });
});

describe('Deal Passport integrity', () => {
  const passport = {
    guildId: '123456789012345678',
    orderId: '507f1f77bcf86cd799439011',
    publicOrderId: 'DF-0001',
    customerId: '223456789012345678',
    sellerId: '323456789012345678',
    productName: 'Logo Design',
    completedAt: new Date('2026-07-10T12:00:00.000Z'),
    paymentConfirmed: true,
    paymentStatus: 'PAYMENT_CONFIRMED',
    refundedAmount: 0,
    deliveryConfirmed: true,
    verificationCode: 'DFP-AB12CD34'
  };

  it('verifies a signed canonical passport', () => {
    const proof = signPassport(passport);
    expect(verifyPassportIntegrity({ ...passport, ...proof }).valid).toBe(true);
  });

  it('detects a modified passport field', () => {
    const proof = signPassport(passport);
    expect(verifyPassportIntegrity({ ...passport, ...proof, productName: 'Modified Product' }).valid).toBe(false);
  });
});
