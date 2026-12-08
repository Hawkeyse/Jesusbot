const { Events, EmbedBuilder, AuditLogEvent } = require('discord.js');
const { SUPPORT_SERVER_ID, SUPPORT_SERVER_ONLY } = require('../config');
const { sendLog } = require('../utils/logger');
const { upsertBotGuild, removeBotGuild } = require('../utils/botGuilds');
const { updatePresence } = require('../utils/presence');
const { sendServerIntroduction } = require('../utils/serverIntroduction');
const { postTopggStats } = require('../utils/topgg');

module.exports = {
  name: Events.GuildCreate,
  once: false,
  async execute(guild) {
    if (guild.id !== SUPPORT_SERVER_ID && !SUPPORT_SERVER_ONLY) {
      await sendServerIntroduction(guild);
    }

    await upsertBotGuild(guild);
    updatePresence(guild.client);

    if (guild.id === SUPPORT_SERVER_ID) {
      postTopggStats(guild.client);
      return;
    }

    // Best-effort lookup of who actually added the bot — requires View Audit Log
    // in that server, so this can silently fail and just say "Unknown".
    let addedBy = 'Unknown';
    try {
      const audit = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 });
      const entry = audit.entries.find(e => e.target?.id === guild.client.user.id);
      if (entry?.executor) addedBy = `${entry.executor.tag} (\`${entry.executor.id}\`)`;
    } catch {
      // Missing permission or fetch failure — leave as "Unknown"
    }

    const joinEmbed = new EmbedBuilder()
      .setColor(0x57F287)
      .setTitle('📥 Bot Added to Server')
      .addFields(
        { name: 'Server', value: `${guild.name} (\`${guild.id}\`)`, inline: false },
        { name: 'Owner', value: `<@${guild.ownerId}>`, inline: true },
        { name: 'Members', value: `${guild.memberCount}`, inline: true },
        { name: 'Added by', value: addedBy, inline: true }
      );
    sendLog(guild.client, 'join', joinEmbed);

    if (!SUPPORT_SERVER_ONLY) {
      postTopggStats(guild.client);
      return;
    }

    console.log(`Leaving unauthorized guild: ${guild.name} (${guild.id})`);

    const leaveEmbed = new EmbedBuilder()
      .setColor(0xFEE75C)
      .setDescription(`🚪 Left unauthorized server **${guild.name}** (\`${guild.id}\`) — Jesus Bot only operates in its support server.`);
    sendLog(guild.client, 'system', leaveEmbed);

    await guild.leave().catch(err => console.error('Failed to leave guild:', err.message));
    await removeBotGuild(guild.id);
    updatePresence(guild.client);
    postTopggStats(guild.client);
  }
};
