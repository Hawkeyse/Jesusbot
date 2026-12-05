const Warning = require('../models/Warning');
const { nextSequence } = require('./counter');

async function addWarning({ guildId, userId, moderatorId, reason }) {
  const warnId = await nextSequence(guildId, 'warn');
  return Warning.create({
    guildId,
    warnId,
    userId,
    moderatorId,
    reason: reason || 'No reason provided'
  });
}

/** Soft-removes an active warning. Returns the warning doc, or null if not found/already removed. */
async function removeWarning({ guildId, userId, warnId, moderatorId }) {
  const warning = await Warning.findOne({ guildId, userId, warnId, active: true });
  if (!warning) return null;

  warning.active = false;
  warning.removedBy = moderatorId;
  warning.removedAt = new Date();
  await warning.save();
  return warning;
}

async function getActiveWarnings(guildId, userId) {
  return Warning.find({ guildId, userId, active: true }).sort({ warnId: 1 });
}

module.exports = { addWarning, removeWarning, getActiveWarnings };
