const crypto = require('node:crypto');
const DealPassport = require('../models/DealPassport');
const { PAYMENT_STATUS } = require('../config/constants');
const env = require('../config/env');

function createVerificationCode() {
  return `DFP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function canonicalPassport(data) {
  return [
    data.guildId,
    String(data.orderId),
    data.publicOrderId,
    data.customerId,
    data.sellerId,
    data.productName,
    new Date(data.completedAt).toISOString(),
    String(Boolean(data.paymentConfirmed)),
    data.paymentStatus || '',
    String(Number(data.refundedAmount || 0)),
    String(Boolean(data.deliveryConfirmed)),
    data.verificationCode
  ].join('|');
}

function signPassport(data) {
  const canonical = canonicalPassport(data);
  return {
    integrityHash: crypto.createHash('sha256').update(canonical).digest('hex'),
    signature: env.passportSigningKey
      ? crypto.createHmac('sha256', env.passportSigningKey).update(canonical).digest('hex')
      : null
  };
}

function verifyPassportIntegrity(passport) {
  const expected = signPassport(passport);
  const hashValid = passport.integrityHash === expected.integrityHash;
  let signatureValid = null;
  if (passport.signature) {
    const actualBuffer = Buffer.from(passport.signature, 'hex');
    const expectedBuffer = expected.signature ? Buffer.from(expected.signature, 'hex') : Buffer.alloc(0);
    signatureValid = actualBuffer.length === expectedBuffer.length
      && actualBuffer.length > 0
      && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
  }
  return { hashValid, signatureValid, valid: hashValid && signatureValid !== false };
}

async function createPassport(order, sellerId) {
  const existing = await DealPassport.findOne({ orderId: order._id });
  if (existing) {
    if (!existing.integrityHash) {
      const proof = signPassport(existing);
      existing.integrityHash = proof.integrityHash;
      existing.signature = proof.signature;
      await existing.save();
    }
    return existing;
  }

  const data = {
    guildId: order.guildId,
    orderId: order._id,
    publicOrderId: order.orderId,
    customerId: order.customerId,
    sellerId,
    productName: order.productSnapshot.name,
    completedAt: order.completedAt,
    paymentConfirmed: Boolean(order.payment.confirmedAt) || order.payment.status === PAYMENT_STATUS.PAYMENT_CONFIRMED,
    paymentStatus: order.payment.status,
    refundedAmount: order.payment.refundedAmount || 0,
    deliveryConfirmed: order.deliveries.some((delivery) => delivery.acceptedAt),
    verificationCode: createVerificationCode()
  };
  return DealPassport.create({ ...data, ...signPassport(data) });
}

async function sealLegacyPassport(passport) {
  if (passport.integrityHash) return passport;
  const proof = signPassport(passport);
  passport.integrityHash = proof.integrityHash;
  passport.signature = proof.signature;
  await passport.save();
  return passport;
}

module.exports = { canonicalPassport, createPassport, createVerificationCode, sealLegacyPassport, signPassport, verifyPassportIntegrity };
