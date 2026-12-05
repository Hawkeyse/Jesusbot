const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require('discord.js');
const DoNotPost = require('../models/DoNotPost');
const { postNotice } = require('../utils/noPostGuard');
const { NO, ENABLE, DISABLE, HAMMER } = require('../utils/emojis');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('donotpost')
    .setDescription('Delete unauthorized posts and ban the sender in one channel')
    .addSubcommand(sub =>
      sub.setName('enable')
        .setDescription('Protect a text channel; unauthorized posts are deleted and the sender is banned')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Text channel where only authorized members may post')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('disable')
        .setDescription('Turn off auto-ban enforcement')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show current do-not-post settings')
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: `${NO} You need Manage Server permission.`, ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'enable') {
      const channel = interaction.options.getChannel('channel');

      await interaction.deferReply({ ephemeral: true });

      const settings = await DoNotPost.findOneAndUpdate(
        { guildId },
        { guildId, enabled: true, channelId: channel.id },
        { upsert: true, new: true }
      );

      // postNotice() already posts the notice itself publicly in `channel` —
      // this is just the mod's own silent acknowledgment.
      const message = await postNotice(interaction.client, settings);
      if (!message) {
        return interaction.editReply(`${NO} Enabled, but I couldn't post the notice in ${channel} — check my permissions there.`);
      }

      return closeSilently(interaction);
    }

    if (sub === 'disable') {
      await interaction.deferReply({ ephemeral: true });
      await DoNotPost.findOneAndUpdate({ guildId }, { enabled: false }, { upsert: true });

      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setDescription(`${DISABLE} Do-not-post enforcement disabled.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'status') {
      await interaction.deferReply({ ephemeral: true });
      const settings = await DoNotPost.findOne({ guildId });

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('🚫 Do-Not-Post Status');

      if (!settings || !settings.enabled) {
        embed.setDescription('Do-not-post enforcement is currently **disabled**.');
      } else {
        embed.addFields(
          { name: 'Status', value: 'Enabled', inline: true },
          { name: 'Channel', value: `<#${settings.channelId}>`, inline: true },
          { name: `${HAMMER} Total bans issued`, value: `${settings.banCount}`, inline: true }
        );
      }

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
