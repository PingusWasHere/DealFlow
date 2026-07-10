const crypto = require('node:crypto');
const env = require('../config/env');
const InventoryItem = require('../models/InventoryItem');
const { recordAudit } = require('./auditService');

function encryptionKey() {
  if (!env.dataEncryptionKey) throw new Error('DATA_ENCRYPTION_KEY must be configured before storing license keys.');
  return crypto.createHash('sha256').update(env.dataEncryptionKey).digest();
}

function encryptSecret(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encryptedValue = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { encryptedValue: encryptedValue.toString('base64'), iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
}

function decryptSecret(secret) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(secret.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(secret.authTag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(secret.encryptedValue, 'base64')), decipher.final()]).toString('utf8');
}

async function configureInventory({ guildId, productId, actorId, mode, quantity = 0, lowStockThreshold = 5 }) {
  const item = await InventoryItem.findOneAndUpdate(
    { guildId, productId },
    { $set: { mode, quantity, lowStockThreshold, updatedBy: actorId } },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId, actorId, action: 'INVENTORY_CONFIGURED', after: { productId, mode, quantity, lowStockThreshold } });
  return item;
}

async function addLicenseKey({ guildId, productId, actorId, value }) {
  const encrypted = encryptSecret(value);
  const item = await InventoryItem.findOneAndUpdate(
    { guildId, productId },
    { $set: { mode: 'LICENSE_KEYS', updatedBy: actorId }, $push: { secrets: encrypted } },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId, actorId, action: 'LICENSE_KEY_ADDED', after: { productId, secretId: item.secrets.at(-1)._id } });
  return item;
}

async function getInventoryStatus(guildId, productId) {
  const item = await InventoryItem.findOne({ guildId, productId });
  if (!item) return null;
  const counts = item.secrets.reduce((result, secret) => {
    result[secret.status] = (result[secret.status] || 0) + 1;
    return result;
  }, {});
  return { item, counts, available: item.mode === 'COUNTED' ? item.quantity : counts.AVAILABLE || 0 };
}

async function reserveProductInventory({ guildId, productId, orderId }) {
  const existing = await InventoryItem.findOne({ guildId, productId });
  if (!existing) return null;
  if (existing.mode === 'COUNTED') {
    const item = await InventoryItem.findOneAndUpdate(
      { _id: existing._id, quantity: { $gt: 0 } },
      { $inc: { quantity: -1 } },
      { new: true }
    );
    if (!item) throw new Error('This product is out of stock.');
    return { inventoryId: item._id, mode: 'COUNTED' };
  }
  const item = await InventoryItem.findOneAndUpdate(
    { _id: existing._id, 'secrets.status': 'AVAILABLE' },
    { $set: { 'secrets.$.status': 'RESERVED', 'secrets.$.reservedForOrderId': orderId } },
    { new: true }
  );
  if (!item) throw new Error('No license key is currently available for this product.');
  return { inventoryId: item._id, mode: 'LICENSE_KEYS' };
}

async function releaseProductInventory(reservation, orderId) {
  if (!reservation?.inventoryId) return;
  if (reservation.mode === 'COUNTED') {
    await InventoryItem.updateOne({ _id: reservation.inventoryId }, { $inc: { quantity: 1 } });
    return;
  }
  await InventoryItem.updateOne(
    { _id: reservation.inventoryId, secrets: { $elemMatch: { status: 'RESERVED', reservedForOrderId: orderId } } },
    { $set: { 'secrets.$.status': 'AVAILABLE', 'secrets.$.reservedForOrderId': null } }
  );
}

async function deliverLicenseKey({ client, order, actorId }) {
  const { sendDelivery } = require('./deliveryService');
  const item = await InventoryItem.findOne({ guildId: order.guildId, productId: order.productId, mode: 'LICENSE_KEYS' });
  if (!item) throw new Error('No license-key inventory exists for this product.');
  const secret = item.secrets.find((entry) => entry.status === 'RESERVED' && String(entry.reservedForOrderId) === String(order._id))
    || item.secrets.find((entry) => entry.status === 'AVAILABLE');
  if (!secret) throw new Error('No license key is currently available.');
  const previousStatus = secret.status;
  const value = decryptSecret(secret);
  secret.status = 'DELIVERED';
  secret.reservedForOrderId = order._id;
  secret.deliveredTo = order.customerId;
  secret.deliveredAt = new Date();
  await item.save();
  try {
    const delivery = await sendDelivery({ client, order, actorId, text: `Your license key: ||${value}||`, isFinal: true });
    await recordAudit({ guildId: order.guildId, order, actorId, action: 'LICENSE_KEY_DELIVERED', after: { secretId: secret._id } });
    return delivery;
  } catch (error) {
    secret.status = previousStatus;
    secret.reservedForOrderId = previousStatus === 'RESERVED' ? order._id : null;
    secret.deliveredTo = null;
    secret.deliveredAt = null;
    await item.save();
    throw error;
  }
}

module.exports = {
  addLicenseKey,
  configureInventory,
  decryptSecret,
  deliverLicenseKey,
  encryptSecret,
  getInventoryStatus,
  releaseProductInventory,
  reserveProductInventory
};
