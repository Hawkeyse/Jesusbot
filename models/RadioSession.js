const mongoose = require('mongoose');

const radioSessionSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  voiceChannelId: { type: String, required: true },
  voiceChannelName: { type: String, required: true },
  guildName: { type: String, required: true },
  guildIconUrl: { type: String, default: null },
  preacherName: { type: String, default: 'Session host' },
  preacherAvatarUrl: { type: String, default: null },
  topic: { type: String, default: null, maxlength: 100 },
  startedBy: { type: String, required: true },
  startedAt: { type: Date, required: true },
  recordingEnabled: { type: Boolean, default: false },
  participantCount: { type: Number, default: 0, min: 0 },
  expiresAt: { type: Date, required: true, expires: 0 }
}, { timestamps: true });

module.exports = mongoose.model('RadioSession', radioSessionSchema);
