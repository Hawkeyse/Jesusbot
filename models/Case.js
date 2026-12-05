const mongoose = require('mongoose');

// Immutable audit log entry — one per moderation action taken on a member.
const caseSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  caseId: { type: Number, required: true }, // per-guild incrementing number, e.g. "Case #12"
  action: {
    type: String,
    required: true,
    enum: ['warn', 'removewarn', 'mute', 'unmute', 'ban', 'unban']
  },
  targetId: { type: String, required: true },
  targetTag: { type: String, default: 'Unknown' },
  moderatorId: { type: String, required: true },
  moderatorTag: { type: String, default: 'Unknown' },
  reason: { type: String, default: 'No reason provided' },
  extra: { type: mongoose.Schema.Types.Mixed, default: {} }, // e.g. { warnId }, { duration }
  createdAt: { type: Date, default: Date.now }
});

caseSchema.index({ guildId: 1, caseId: 1 }, { unique: true });
caseSchema.index({ guildId: 1, targetId: 1 });

module.exports = mongoose.model('Case', caseSchema);
