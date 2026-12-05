const { Events, EmbedBuilder } = require('discord.js');
const { SUPPORT_SERVER_ID, WELCOME_CHANNEL_ID, SUPPORT_SERVER_JOIN_ROLE_ID } = require('../config');
const { sendLog } = require('../utils/logger');
const { buildWelcomeEmbed } = require('../utils/serverEmbeds');
const ModerationSettings = require('../models/ModerationSettings');

module.exports = {
  name: Events.GuildMemberAdd,
  once: false,
  async execute(member) {
    try {
      const moderationSettings = await ModerationSettings.findOne({ guildId: member.guild.id });
      if (moderationSettings?.verificationEnabled) {
        const websiteUrl = (process.env.WEBSITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
        const verificationUrl = `${websiteUrl}/verification.html?guildId=${encodeURIComponent(member.guild.id)}`;
        await member.send(
          `Welcome to **${member.guild.name}**! Please complete the human verification challenge to receive access: ${verificationUrl}`
        );
      }
    } catch (error) {
      console.error(`[moderation] Could not start verification for ${member.user.id}:`, error.message);
    }

    if (member.guild.id !== SUPPORT_SERVER_ID) return;

    const logEmbed = new EmbedBuilder()
      .setColor(0x57F287)
      .setDescription(`📥 **${member.user.tag}** joined (${member.guild.memberCount} members)`);
    sendLog(member.client, 'join', logEmbed);

    if (SUPPORT_SERVER_JOIN_ROLE_ID) {
      member.roles.add(SUPPORT_SERVER_JOIN_ROLE_ID).catch(err => {
        console.error('Failed to assign join role:', err.message);
      });
    }

    const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null);
    if (!channel) return;

    channel.send({ content: `${member}`, embeds: [buildWelcomeEmbed(member)] }).catch(err => {
      console.error('Failed to send welcome message:', err.message);
    });
  }
};
