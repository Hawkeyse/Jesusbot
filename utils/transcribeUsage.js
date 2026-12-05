const TranscriptSettings = require('../models/TranscriptSettings');
const { getTranscribeMinuteLimit, getPlan, hasPremiumAccess } = require('./subscription');

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Reset usage if the current period has elapsed, then return current usage
 * against the guild's current transcription allowance.
 *
 * Usage currently renews monthly for all servers while premium features are open.
 *
 * Returns { limitMinutes, usedMinutes, remainingMinutes, settings, plan }
 */
async function getUsage(guildId) {
  let settings = await TranscriptSettings.findOne({ guildId });
  const plan = await getPlan(guildId);
  const limitMinutes = await getTranscribeMinuteLimit(guildId);

  if (!settings) {
    return { limitMinutes, usedMinutes: 0, remainingMinutes: limitMinutes, settings: null, plan };
  }

  if (hasPremiumAccess(plan)) {
    const periodStart = settings.usagePeriodStart ? settings.usagePeriodStart.getTime() : 0;
    if (Date.now() - periodStart > MONTH_MS) {
      settings = await TranscriptSettings.findOneAndUpdate(
        { guildId },
        { minutesUsedThisMonth: 0, usagePeriodStart: new Date() },
        { new: true }
      );
    }
  }

  const usedMinutes = settings.minutesUsedThisMonth || 0;
  return {
    limitMinutes,
    usedMinutes,
    remainingMinutes: Math.max(0, limitMinutes - usedMinutes),
    settings,
    plan
  };
}

async function addUsage(guildId, minutes) {
  if (!minutes || minutes <= 0) return;
  await TranscriptSettings.findOneAndUpdate(
    { guildId },
    { $inc: { minutesUsedThisMonth: minutes } }
  );
}

module.exports = { getUsage, addUsage };
