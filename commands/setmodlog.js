const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const { NO, ENABLE, DISABLE } = require('../utils/emojis');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setmodlog')
    .setDescription('Choose where moderation action logs are posted')
    .addSubcommand(sub =>
      sub.setName('channel')
        .setDescription('Set the mod-log channel')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Channel for ban/mute/lock logs')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('disable')
        .setDescription('Turn off moderation logs for this server')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show current mod-log channel')
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: `${NO} You need **Manage Server** permission.`, ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'channel') {
      const channel = interaction.options.getChannel('channel');

      await interaction.deferReply({ ephemeral: true });

      await GuildSettings.findOneAndUpdate(
        { guildId },
        { guildId, modLogChannelId: channel.id },
        { upsert: true }
      );

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setDescription(`${ENABLE} Moderation logs will be posted in ${channel}.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'disable') {
      await interaction.deferReply({ ephemeral: true });

      await GuildSettings.findOneAndUpdate(
        { guildId },
        { guildId, modLogChannelId: null },
        { upsert: true }
      );

      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setDescription(`${DISABLE} Moderation logs disabled for this server.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'status') {
      await interaction.deferReply({ ephemeral: true });
      const settings = await GuildSettings.findOne({ guildId });

      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('📋 Mod Log Status');
      embed.setDescription(
        settings?.modLogChannelId
          ? `Logging to <#${settings.modLogChannelId}>`
          : 'Moderation logs are **not set**.\nUse `/setmodlog channel` to set one.'
      );

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
