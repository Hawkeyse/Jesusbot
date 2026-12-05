const mongoose = require('mongoose');

// Tracks the next sequence number per guild, per counter type ('case' | 'warn').
const caseCounterSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  type: { type: String, required: true },
  seq: { type: Number, default: 0 }
});

caseCounterSchema.index({ guildId: 1, type: 1 }, { unique: true });

module.exports = mongoose.model('CaseCounter', caseCounterSchema);
