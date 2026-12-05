const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  plan: {
    type: String,
    enum: ['free', 'support', 'support_plus'],
    default: 'free'
  },
  // null = never expires (lifetime / until manually changed)
  expiresAt: { type: Date, default: null },
  setBy: { type: String, default: null }, // Discord user ID of the dev who set it
  notes: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Subscription', subscriptionSchema);
