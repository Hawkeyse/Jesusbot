const Subscription = require('../models/Subscription');

// Keep premium entitlements open until paid plans launch.
const PREMIUM_FEATURES_ENABLED = false;

const PLAN_LABELS = {
  free: '🆓 Free',
  support: '💙 Support ($4.99/mo)',
  support_plus: '✝️ Support Plus ($9.99/mo)'
};

/**
 * Get the active plan for a guild.
 * Returns 'free' if no record or expired.
 */
async function getPlan(guildId) {
  const sub = await Subscription.findOne({ guildId });
  if (!sub) return 'free';

  if (sub.expiresAt && sub.expiresAt < new Date()) {
    sub.plan = 'free';
    sub.expiresAt = null;
    await sub.save();
    return 'free';
  }

  return sub.plan;
}

async function getSubscription(guildId) {
  return Subscription.findOne({ guildId });
}

function isPaid(plan) {
  return plan === 'support' || plan === 'support_plus';
}

function hasPremiumAccess(plan) {
  return !PREMIUM_FEATURES_ENABLED || isPaid(plan);
}

// AI usage limits are handled in utils/aiUsage. Premium entitlements are
// temporarily available to every server until paid plans launch.

// Monthly VC transcription minutes included per plan
const TRANSCRIBE_MINUTES = {
  free: 30,
  support: 300, // 5 hrs
  support_plus: 900 // 15 hrs
};

async function getTranscribeMinuteLimit(guildId) {
  const plan = await getPlan(guildId);
  return hasPremiumAccess(plan) ? Infinity : TRANSCRIBE_MINUTES[plan] ?? TRANSCRIBE_MINUTES.free;
}

module.exports = {
  getPlan,
  getSubscription,
  isPaid,
  hasPremiumAccess,
  PLAN_LABELS,
  getTranscribeMinuteLimit,
  TRANSCRIBE_MINUTES
};
