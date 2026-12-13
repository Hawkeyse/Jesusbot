const mongoose = require('mongoose');

const autoSettingsSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },

  // Auto Prayer
  prayerEnabled: { type: Boolean, default: false },
  prayerChannelId: { type: String, default: null },
  prayerTime: { type: String, default: '08:00' }, // HH:mm in server timezone (UTC for simplicity)
  prayerCron: { type: String, default: '0 8 * * *' }, // derived from prayerTime
  prayerIntervalHours: { type: Number, default: null }, // null = once daily, otherwise every N hours

  // Auto Quote / Auto Verse
  quoteEnabled: { type: Boolean, default: false },
  quoteChannelId: { type: String, default: null },
  quoteIntervalHours: { type: Number, default: 6 }, // every N hours
  quoteCron: { type: String, default: '0 */6 * * *' },

  // Ping options for auto-verse
  // 'none' | 'everyone' | 'role'
  quotePingType: { type: String, default: 'none', enum: ['none', 'everyone', 'role'] },
  quotePingRoleId: { type: String, default: null },

  // Bible translation (bible-api.com identifiers)
  quoteTranslation: { type: String, default: 'web' },

  // Post format for auto-verse — 'text' (embed) or 'canvas' (rendered image card)
  quoteFormat: { type: String, default: 'text', enum: ['text', 'canvas'] },

  // Daily Light
  dailyLightEnabled: { type: Boolean, default: false },
  dailyLightChannelId: { type: String, default: null },
  dailyLightIntervalHours: { type: Number, default: 24 },
  dailyLightCron: { type: String, default: '0 8 * * *' },
  dailyLightFormat: { type: String, default: 'canvas', enum: ['text', 'canvas'] },
  dailyLightColor: { type: String, default: 'random' },
  dailyLightPingType: { type: String, default: 'none', enum: ['none', 'everyone', 'role'] },
  dailyLightPingRoleId: { type: String, default: null },
  recentDailyLightTexts: { type: [String], default: [] },
  recentDailyLightThemes: { type: [String], default: [] },

  // Auto Reflection (daily faith/reflection question)
  reflectionEnabled: { type: Boolean, default: false },
  reflectionChannelId: { type: String, default: null },
  reflectionTime: { type: String, default: '08:00' }, // HH:mm UTC
  reflectionCron: { type: String, default: '0 8 * * *' },
  reflectionIntervalHours: { type: Number, default: null }, // null = once daily, otherwise every N hours

  // Ping options for auto-reflection — same shape as auto-verse
  reflectionPingType: { type: String, default: 'none', enum: ['none', 'everyone', 'role'] },
  reflectionPingRoleId: { type: String, default: null },

  // Recent-content memory for repeat-avoidance — persisted in the DB (not
  // just in-memory) so a bot restart doesn't lose track of what was already
  // posted and start repeating itself.
  recentPrayerTexts: { type: [String], default: [] },
  recentPrayerFocuses: { type: [String], default: [] },
  recentVerseRefs: { type: [String], default: [] },
  recentVerseThemes: { type: [String], default: [] },
  recentReflections: { type: [String], default: [] },
  recentReflectionTopics: { type: [String], default: [] },
  recentAutoContentKeys: { type: [String], default: [] }
});

module.exports = mongoose.model('AutoSettings', autoSettingsSchema);
