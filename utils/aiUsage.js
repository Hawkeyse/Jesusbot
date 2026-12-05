const AiUsage = require('../models/AiUsage');
const { getPlan, isPaid, hasPremiumAccess } = require('./subscription');

// Retained for when premium metering is enabled; current access is unlimited.
const FREE_MINUTES = 40;

const FEATURES = {
  aichat: 'AI Chat',
  aimod: 'AI Moderation',
  aivoice: 'AI Voice Chat'
};

function currentMinute() {
  return Math.floor(Date.now() / 60000);
}

function shape(feature, usedMinutes, plan) {
  const paid = isPaid(plan);
  const unlimited = hasPremiumAccess(plan);
  return {
    feature,
    label: FEATURES[feature] || feature,
    plan,
    paid,
    unlimited,
    usedMinutes,
    limitMinutes: unlimited ? Infinity : FREE_MINUTES,
    remainingMinutes: unlimited ? Infinity : Math.max(0, FREE_MINUTES - usedMinutes)
  };
}

async function getAiUsage(guildId, feature) {
  const [plan, doc] = await Promise.all([
    getPlan(guildId),
    AiUsage.findOne({ guildId, feature })
  ]);
  return shape(feature, doc?.minutesUsed || 0, plan);
}

/** All three buckets at once, for /subscribemenu and the status subcommands. */
async function getAllAiUsage(guildId) {
  const [plan, docs] = await Promise.all([
    getPlan(guildId),
    AiUsage.find({ guildId })
  ]);
  const used = new Map(docs.map(d => [d.feature, d.minutesUsed || 0]));
  return Object.keys(FEATURES).map(f => shape(f, used.get(f) || 0, plan));
}

/**
 * Gate a single AI feature according to its current entitlement.
 */
async function checkAiAccess(guildId, feature) {
  const usage = await getAiUsage(guildId, feature);
  if (usage.unlimited) return { ...usage, allowed: true, reason: 'unlimited' };
  if (usage.remainingMinutes > 0) return { ...usage, allowed: true, reason: 'free_minutes' };
  return { ...usage, allowed: false, reason: 'exhausted' };
}

/**
 * Charge the current clock-minute to this feature, at most once. Ten AI replies
 * in the same minute cost one minute, and an idle server is never charged at
 * all — that's what makes the 40 minutes "active" minutes rather than a
 * countdown that drains while nobody is talking.
 *
 * Returns true when this call is the one that consumed the minute.
 */
async function billActiveMinute(guildId, feature) {
  const minute = currentMinute();
  try {
    await AiUsage.findOneAndUpdate(
      { guildId, feature, lastBilledMinute: { $ne: minute } },
      {
        $inc: { minutesUsed: 1 },
        $set: { lastBilledMinute: minute, updatedAt: new Date() },
        $setOnInsert: { firstUsedAt: new Date() }
      },
      { upsert: true }
    );
    return true;
  } catch (err) {
    // A duplicate key here means the row exists but the filter skipped it,
    // i.e. this minute is already paid for. Two replies racing inside one
    // minute land here too, which is exactly the behaviour we want.
    if (err.code === 11000) return false;
    throw err;
  }
}

/**
 * Charge a known run of minutes — used by voice, where a session has a real
 * measured duration rather than scattered per-message activity.
 */
async function billMinutes(guildId, feature, minutes) {
  const whole = Math.max(0, Math.round(minutes || 0));
  if (!whole) return;
  await AiUsage.findOneAndUpdate(
    { guildId, feature },
    {
      $inc: { minutesUsed: whole },
      $set: { lastBilledMinute: currentMinute(), updatedAt: new Date() },
      $setOnInsert: { firstUsedAt: new Date() }
    },
    { upsert: true }
  );
}

/** Give a server its free minutes back (used by /setsub). */
async function resetAiUsage(guildId, feature = null) {
  const filter = feature ? { guildId, feature } : { guildId };
  await AiUsage.updateMany(filter, {
    $set: { minutesUsed: 0, lastBilledMinute: 0, updatedAt: new Date() }
  });
}

/** The one place the "you're out of free minutes" wording lives. */
function outOfMinutesMessage(feature) {
  const label = FEATURES[feature] || feature;
  return (
    `**${label}: free minutes used up.**\n` +
    `Every server gets **${FREE_MINUTES} free minutes** of ${label} — that's ${FREE_MINUTES} minutes in ` +
    `which it actually replied, not ${FREE_MINUTES} minutes on a clock.\n\n` +
    `Auto-prayer, auto-verse and auto-reflection stay **free and unlimited**. ` +
    `To keep using ${label}, see \`/subscribemenu\`.`
  );
}

function formatMinutes(usage) {
  return usage.unlimited
    ? 'Unlimited (for now)'
    : `${usage.usedMinutes}/${usage.limitMinutes} min used`;
}

module.exports = {
  FREE_MINUTES,
  FEATURES,
  getAiUsage,
  getAllAiUsage,
  checkAiAccess,
  billActiveMinute,
  billMinutes,
  resetAiUsage,
  outOfMinutesMessage,
  formatMinutes
};
