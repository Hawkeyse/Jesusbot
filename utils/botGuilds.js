const BotGuild = require('../models/BotGuild');

function guildSnapshot(guild) {
  return {
    guildId: guild.id,
    name: guild.name,
    iconURL: guild.iconURL({ size: 128 }) || null,
    memberCount: guild.memberCount || 0
  };
}

async function upsertBotGuild(guild) {
  await BotGuild.findOneAndUpdate(
    { guildId: guild.id },
    { $set: guildSnapshot(guild) },
    { upsert: true }
  ).catch(err => console.error('[botGuilds] upsert failed:', err.message));
}

async function removeBotGuild(guildId) {
  await BotGuild.deleteOne({ guildId }).catch(err => console.error('[botGuilds] remove failed:', err.message));
}

/**
 * Full resync on startup — upserts every guild the bot is currently in and
 * removes any stale record for a guild it's no longer in (covers guildDelete
 * events that were missed while the bot was offline).
 */
async function syncAllBotGuilds(client) {
  try {
    const liveIds = [...client.guilds.cache.keys()];

    await Promise.all(client.guilds.cache.map(guild => upsertBotGuild(guild)));
    await BotGuild.deleteMany({ guildId: { $nin: liveIds } });

    console.log(`[botGuilds] Synced ${liveIds.length} guild(s).`);
  } catch (err) {
    console.error('[botGuilds] Full sync failed:', err.message);
  }
}

module.exports = { upsertBotGuild, removeBotGuild, syncAllBotGuilds };
