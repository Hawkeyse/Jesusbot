const mongoose = require('mongoose');

const guildSettingsSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  modLogChannelId: { type: String, default: null },
  aiChatChannelId: { type: String, default: null },
  announcementChannelId: { type: String, default: null },
  announcementOptOut: { type: Boolean, default: false }
});

module.exports = mongoose.model('GuildSettings', guildSettingsSchema);
