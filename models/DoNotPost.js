const mongoose = require('mongoose');

// A "do not post" / authorized-messages-only channel: any unauthorized message
// posted there gets an instant ban. We keep the notice message's ID so restarts
// edit the existing post instead of spamming a new one every time.
const doNotPostSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  enabled: { type: Boolean, default: false },
  channelId: { type: String, default: null },
  messageId: { type: String, default: null },
  banCount: { type: Number, default: 0 }
});

module.exports = mongoose.model('DoNotPost', doNotPostSchema);
