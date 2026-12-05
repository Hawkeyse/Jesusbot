const mongoose = require('mongoose');

const moderationSettingsSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  verificationEnabled: { type: Boolean, default: false },
  verificationRoleId: { type: String, default: null },
  reviewNewAccounts: { type: Boolean, default: false },
  minimumAccountAgeDays: { type: Number, default: 7, min: 1, max: 90 }
});

module.exports = mongoose.model('ModerationSettings', moderationSettingsSchema);
