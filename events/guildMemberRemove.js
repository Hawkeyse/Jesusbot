const { Events, EmbedBuilder } = require('discord.js');
const { SUPPORT_SERVER_ID, WELCOME_CHANNEL_ID } = require('../config');
const { sendLog } = require('../utils/logger');
const { buildGoodbyeEmbed } = require('../utils/serverEmbeds');

module.exports = {
  name: Events.GuildMemberRemove,
  once: false,
  async execute(member) {
    if (member.guild.id !== SUPPORT_SERVER_ID) return;

    const logEmbed = new EmbedBuilder()
      .setColor(0xED4245)
      .setDescription(`📤 **${member.user.tag}** left (${member.guild.memberCount} members)`);
    sendLog(member.client, 'leave', logEmbed);

    const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null);
    if (!channel) return;

    channel.send({ embeds: [buildGoodbyeEmbed(member)] }).catch(err => {
      console.error('Failed to send goodbye message:', err.message);
    });
  }
};
