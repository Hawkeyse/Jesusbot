const mongoose = require('mongoose');

// Lightweight record of every guild the bot currently occupies — lets the
// website check "is the bot in this server?" via Mongo instead of hitting
// the Discord API on every dashboard page load.
const botGuildSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  name: { type: String, default: '' },
  iconURL: { type: String, default: null },
  memberCount: { type: Number, default: 0 },
  addedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('BotGuild', botGuildSchema);
