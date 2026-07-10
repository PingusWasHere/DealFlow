const { Schema, model } = require('mongoose');
const { ORDER_STATUS, PAYMENT_STATUS } = require('../config/constants');

const noteSchema = new Schema({
  authorId: { type: String, required: true },
  content: { type: String, required: true, maxlength: 2000 },
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const deliverySchema = new Schema({
  authorId: { type: String, required: true },
  messageId: String,
  fileName: String,
  fileUrl: String,
  fileSize: Number,
  text: { type: String, maxlength: 2000 },
  version: { type: Number, required: true, min: 1 },
  isFinal: { type: Boolean, default: false },
  acceptedAt: Date,
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const statusHistorySchema = new Schema({
  from: String,
  to: { type: String, required: true },
  actorId: { type: String, required: true },
  reason: { type: String, maxlength: 500 },
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const deadlineHistorySchema = new Schema({
  from: Date,
  to: { type: Date, required: true },
  actorId: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 500 },
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const milestoneSchema = new Schema({
  name: { type: String, required: true, maxlength: 100 },
  percentage: { type: Number, default: null, min: 0, max: 100 },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, uppercase: true, maxlength: 12 },
  status: { type: String, enum: ['PENDING', 'PAYMENT_REQUESTED', 'PAID', 'APPROVED', 'CANCELLED'], default: 'PENDING' },
  paymentIntentId: { type: Schema.Types.ObjectId, ref: 'PaymentIntent', default: null },
  deadline: Date,
  paidAt: Date,
  approvedAt: Date,
  createdBy: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const revisionSchema = new Schema({
  number: { type: Number, required: true, min: 1 },
  requestedBy: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 500 },
  requestedChanges: { type: String, required: true, maxlength: 2000 },
  status: { type: String, enum: ['REQUESTED', 'IN_PROGRESS', 'READY', 'ACCEPTED', 'REJECTED'], default: 'REQUESTED' },
  newDeadline: Date,
  createdAt: { type: Date, default: Date.now },
  completedAt: Date
}, { _id: true });

const flowPulseFactorSchema = new Schema({
  code: { type: String, required: true },
  label: { type: String, required: true },
  points: { type: Number, required: true },
  evidence: { type: String, required: true }
}, { _id: false });

const flowPulseRecommendationSchema = new Schema({
  code: { type: String, required: true },
  label: { type: String, required: true },
  priority: { type: Number, required: true }
}, { _id: false });

const orderSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  orderId: { type: String, required: true },
  channelId: { type: String, index: true },
  messageId: String,
  historyThreadId: String,
  deliveryThreadId: String,
  staffThreadId: String,
  customerId: { type: String, required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  productSnapshot: {
    name: { type: String, required: true },
    category: String,
    basePrice: Number,
    currency: String
  },
  request: {
    description: { type: String, required: true, maxlength: 4000 },
    budget: { type: String, maxlength: 100 },
    referenceLinks: { type: String, maxlength: 1000 },
    additionalInformation: { type: String, maxlength: 2000 }
  },
  assignedStaffId: { type: String, index: true, default: null },
  price: {
    amount: { type: Number, min: 0 },
    currency: { type: String, default: 'EUR' }
  },
  commerce: {
    quoteId: { type: Schema.Types.ObjectId, ref: 'Quote', default: null },
    couponCode: { type: String, default: null },
    subtotal: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    tax: { type: Number, default: 0, min: 0 },
    taxBps: { type: Number, default: 0, min: 0, max: 10_000 },
    conversion: {
      fromCurrency: String,
      toCurrency: String,
      rate: Number,
      feeBps: Number,
      lockedAt: Date
    },
    campaignCode: { type: String, default: null },
    affiliateCode: { type: String, default: null },
    affiliateSettledAt: { type: Date, default: null },
    inventoryReservation: {
      inventoryId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', default: null },
      mode: { type: String, enum: ['COUNTED', 'LICENSE_KEYS'], default: null }
    }
  },
  milestones: { type: [milestoneSchema], default: [] },
  revisions: { type: [revisionSchema], default: [] },
  payment: {
    status: { type: String, enum: Object.values(PAYMENT_STATUS), default: PAYMENT_STATUS.NOT_REQUESTED },
    method: String,
    confirmedBy: String,
    confirmedAt: Date,
    transactionReference: String,
    paymentIntentId: { type: Schema.Types.ObjectId, ref: 'PaymentIntent' },
    txHash: String,
    networkName: String,
    assetSymbol: String,
    amountAtomic: String,
    confirmations: { type: Number, default: 0 },
    payerAddress: String,
    detectedAt: Date,
    refundedAmount: { type: Number, default: 0, min: 0 },
    refundedAt: Date,
    refundReason: String
  },
  status: { type: String, required: true, maxlength: 32, default: ORDER_STATUS.REQUEST_RECEIVED, index: true },
  statusLabelOverride: { type: String, default: null, maxlength: 80 },
  statusHistory: { type: [statusHistorySchema], default: [] },
  deadline: { type: Date, index: true },
  deadlineHistory: { type: [deadlineHistorySchema], default: [] },
  progress: { type: Number, default: 0, min: 0, max: 100 },
  customerNotes: { type: [noteSchema], default: [] },
  staffNotes: { type: [noteSchema], default: [] },
  deliveries: { type: [deliverySchema], default: [] },
  reviewId: { type: Schema.Types.ObjectId, ref: 'Review' },
  passportId: { type: Schema.Types.ObjectId, ref: 'DealPassport' },
  disputeId: { type: Schema.Types.ObjectId, ref: 'Dispute' },
  flowPulse: {
    score: { type: Number, default: 0, min: 0, max: 100 },
    level: { type: String, enum: ['STABLE', 'WATCH', 'AT_RISK', 'CRITICAL'], default: 'STABLE' },
    confidence: { type: Number, default: 0, min: 0, max: 100 },
    trend: { type: String, enum: ['RISING', 'STABLE', 'FALLING'], default: 'STABLE' },
    delta: { type: Number, default: 0, min: -100, max: 100 },
    factors: { type: [flowPulseFactorSchema], default: [] },
    recommendations: { type: [flowPulseRecommendationSchema], default: [] },
    calculatedAt: Date,
    lastAlertAt: Date
  },
  remindersSent: { type: [String], default: [] },
  completedAt: Date,
  loyaltyAwardedAt: Date,
  archivedAt: Date,
  deletedAt: Date
}, {
  timestamps: true,
  optimisticConcurrency: true
});

orderSchema.index({ guildId: 1, orderId: 1 }, { unique: true });
orderSchema.index({ guildId: 1, status: 1, deadline: 1 });

module.exports = model('Order', orderSchema);
