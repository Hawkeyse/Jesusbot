const mongoose = require('mongoose');

const transcriptSettingsSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  transcriptChannelId: { type: String, required: true },
  announceSpeakers: { type: Boolean, default: true },

  // Monthly VC transcription usage, capped per subscription plan
  minutesUsedThisMonth: { type: Number, default: 0 },
  usagePeriodStart: { type: Date, default: Date.now }
});

module.exports = mongoose.model('TranscriptSettings', transcriptSettingsSchema);
