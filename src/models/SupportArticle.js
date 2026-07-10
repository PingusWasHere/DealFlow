const { Schema, model } = require('mongoose');

const supportArticleSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  question: { type: String, required: true, maxlength: 300 },
  answer: { type: String, required: true, maxlength: 3000 },
  tags: [{ type: String, maxlength: 40 }],
  active: { type: Boolean, default: true },
  createdBy: { type: String, required: true },
  updatedBy: { type: String, required: true }
}, { timestamps: true });

supportArticleSchema.index({ guildId: 1, question: 1 }, { unique: true });

module.exports = model('SupportArticle', supportArticleSchema);
