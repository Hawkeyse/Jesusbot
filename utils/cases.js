const Case = require('../models/Case');
const { nextSequence } = require('./counter');

/**
 * Record a moderation action in the case log.
 * `target`/`moderator` need only `.id` and `.tag` (a Discord User works, or a
 * plain { id, tag } object for actions where the target user object isn't available).
 */
async function logCase({ guildId, action, target, moderator, reason, extra = {} }) {
  const caseId = await nextSequence(guildId, 'case');
  return Case.create({
    guildId,
    caseId,
    action,
    targetId: target.id,
    targetTag: target.tag || target.username || 'Unknown',
    moderatorId: moderator.id,
    moderatorTag: moderator.tag || moderator.username || 'Unknown',
    reason: reason || 'No reason provided',
    extra
  });
}

/** All cases for a user in a guild, most recent first. */
async function getUserCases(guildId, userId) {
  return Case.find({ guildId, targetId: userId }).sort({ caseId: -1 });
}

async function getCaseById(guildId, caseId) {
  return Case.findOne({ guildId, caseId });
}

module.exports = { logCase, getUserCases, getCaseById };
