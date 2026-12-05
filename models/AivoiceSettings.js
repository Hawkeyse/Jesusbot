const mongoose = require('mongoose');

const aivoiceSettingsSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  readChannelId: { type: String, default: null },

  // Sermon series continuity — when a sermon is asked for without a specific
  // topic, it picks up with nextSermonTopic instead of repeating itself.
  lastSermonTopic: { type: String, default: null },
  nextSermonTopic: { type: String, default: null }
});

module.exports = mongoose.model('AivoiceSettings', aivoiceSettingsSchema);
