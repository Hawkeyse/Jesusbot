const { Events, EmbedBuilder } = require('discord.js');
const { SUPPORT_SERVER_ID } = require('../config');
const { sendLog } = require('../utils/logger');
const { removeBotGuild } = require('../utils/botGuilds');
const { updatePresence } = require('../utils/presence');
const { postTopggStats } = require('../utils/topgg');

module.exports = {
  name: Events.GuildDelete,
  once: false,
  async execute(guild) {
    await removeBotGuild(guild.id);
    updatePresence(guild.client);
    postTopggStats(guild.client);

    if (guild.id === SUPPORT_SERVER_ID) return;

    // Discord doesn't distinguish "kicked" from "banned" from "guild deleted"
    // at this event — all three just mean the bot no longer has access.
    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setTitle('📤 Bot Removed from Server')
      .addFields(
        { name: 'Server', value: `${guild.name} (\`${guild.id}\`)`, inline: false },
        { name: 'Members (last known)', value: `${guild.memberCount ?? 'Unknown'}`, inline: true }
      );

    sendLog(guild.client, 'leave', embed);
  }
};
