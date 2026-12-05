const mongoose = require('mongoose');

const moderationReviewSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  userId: { type: String, required: true },
  accountCreatedAt: { type: Date, required: true },
  verifiedAt: { type: Date, default: Date.now },
  status: { type: String, enum: ['open', 'reviewed'], default: 'open' }
}, { timestamps: true });

moderationReviewSchema.index({ guildId: 1, userId: 1, status: 1 }, { unique: true });

module.exports = mongoose.model('ModerationReview', moderationReviewSchema);
