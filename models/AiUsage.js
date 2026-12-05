const mongoose = require('mongoose');

const aiUsageSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  // 'aichat' | 'aimod' | 'aivoice' — one row per feature, so each gets its own
  // free allowance and burning through one never touches the others.
  feature: { type: String, required: true },
  minutesUsed: { type: Number, default: 0 },
  // Epoch minute (floor(ms / 60000)) that was billed most recently. Lets a
  // burst of AI replies inside the same minute cost exactly one minute.
  lastBilledMinute: { type: Number, default: 0 },
  firstUsedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

aiUsageSchema.index({ guildId: 1, feature: 1 }, { unique: true });

module.exports = mongoose.model('AiUsage', aiUsageSchema);
