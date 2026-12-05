const mongoose = require('mongoose');

const warningSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  warnId: { type: Number, required: true }, // per-guild incrementing number, referenced by /removewarn
  userId: { type: String, required: true },
  moderatorId: { type: String, required: true },
  reason: { type: String, default: 'No reason provided' },
  active: { type: Boolean, default: true }, // false once removed — kept for history, not deleted
  removedBy: { type: String, default: null },
  removedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});

warningSchema.index({ guildId: 1, warnId: 1 }, { unique: true });
warningSchema.index({ guildId: 1, userId: 1, active: 1 });

module.exports = mongoose.model('Warning', warningSchema);
