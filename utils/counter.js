const CaseCounter = require('../models/CaseCounter');

/** Atomically get the next number in a per-guild sequence (e.g. next case/warn number). */
async function nextSequence(guildId, type) {
  const counter = await CaseCounter.findOneAndUpdate(
    { guildId, type },
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  );
  return counter.seq;
}

module.exports = { nextSequence };
