const { Schema, model } = require('mongoose');

const secretSchema = new Schema({
  encryptedValue: { type: String, required: true },
  iv: { type: String, required: true },
  authTag: { type: String, required: true },
  status: { type: String, enum: ['AVAILABLE', 'RESERVED', 'DELIVERED', 'REVOKED'], default: 'AVAILABLE', index: true },
  reservedForOrderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
  deliveredTo: String,
  deliveredAt: Date,
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const inventoryItemSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  mode: { type: String, enum: ['COUNTED', 'LICENSE_KEYS'], default: 'COUNTED' },
  quantity: { type: Number, default: 0, min: 0 },
  lowStockThreshold: { type: Number, default: 5, min: 0 },
  lowStockAlertedAt: Date,
  secrets: { type: [secretSchema], default: [] },
  updatedBy: { type: String, required: true }
}, { timestamps: true });

inventoryItemSchema.index({ guildId: 1, productId: 1 }, { unique: true });

module.exports = model('InventoryItem', inventoryItemSchema);
