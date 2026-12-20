const RECENT_LIMIT = 10;

function normalizeContent(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRecentContent(value, recent) {
  const normalized = normalizeContent(value);
  return Boolean(normalized) && recent.some(item => {
    const previous = normalizeContent(item);
    return previous === normalized || (previous.length >= 200 && normalized.startsWith(previous));
  });
}

function chooseUnseen(items, recent, random = Math.random, keyOf = value => value) {
  const recentKeys = new Set(recent.map(normalizeContent));
  const unseen = items.filter(item => {
    const key = normalizeContent(keyOf(item));
    return key && !recentKeys.has(key);
  });
  if (!unseen.length) return null;

  const index = Math.min(unseen.length - 1, Math.floor(random() * unseen.length));
  return unseen[index];
}

async function generateFresh(generate, recent, keyOf = value => value, reserve = async () => true) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const candidate = await generate(attempt);
    if (!candidate || isRecentContent(keyOf(candidate), recent)) continue;
    if (await reserve(keyOf(candidate))) return candidate;
  }
  return null;
}

async function reserveAutoContent(AutoSettings, guildId, value) {
  const key = normalizeContent(value);
  if (!key) return false;

  const result = await AutoSettings.updateOne(
    { guildId, recentAutoContentKeys: { $ne: key } },
    { $push: { recentAutoContentKeys: { $each: [key], $slice: -RECENT_LIMIT } } }
  );
  return result.modifiedCount === 1;
}

async function getRecent(AutoSettings, guildId, field) {
  if (arguments.length === 2) {
    field = guildId;
    guildId = AutoSettings;
    AutoSettings = require('../models/AutoSettings');
  }
  const doc = await AutoSettings.findOne({ guildId }, { [field]: 1 }).lean();
  return doc && Array.isArray(doc[field]) ? doc[field] : [];
}

async function rememberRecent(AutoSettings, guildId, field, value) {
  const result = await AutoSettings.updateOne(
    { guildId },
    { $push: { [field]: { $each: [value], $slice: -RECENT_LIMIT } } }
  );
  if (result.matchedCount !== 1) {
    throw new Error(`Could not save recent ${field} for guild ${guildId}: auto settings were not found`);
  }
}

module.exports = {
  chooseUnseen,
  generateFresh,
  getRecent,
  isRecentContent,
  rememberRecent,
  reserveAutoContent
};
