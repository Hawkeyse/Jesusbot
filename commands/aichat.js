const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const { NO, ENABLE, DISABLE, BIBLE } = require('../utils/emojis');
const { checkAiAccess, outOfMinutesMessage, formatMinutes, FREE_MINUTES } = require('../utils/aiUsage');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('aichat')
    .setDescription('Set up a channel for Bible and faith questions')
    .addSubcommand(sub =>
      sub.setName('setup')
        .setDescription('Choose the channel where members can ask questions')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Channel for Bible and faith questions')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('disable')
        .setDescription('Disable AI chat for this server')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show the AI chat channel and current access')
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: `${NO} You need **Manage Server** permission.`, ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'setup') {
      const access = await checkAiAccess(guildId, 'aichat');
      if (!access.allowed) {
        return interaction.reply({ content: `${NO} ${outOfMinutesMessage('aichat')}`, ephemeral: true });
      }

      // Setting the channel is free — minutes are only spent in the minutes
      // where the AI actually replies (see events/messageCreate.js).
      const minutesNote = access.unlimited
        ? ''
        : `\n\n🎁 **${access.remainingMinutes} of ${FREE_MINUTES} free AI Chat minutes left.** ` +
          `A minute only counts when I actually reply, so an idle channel costs nothing.`;

      const channel = interaction.options.getChannel('channel');

      await interaction.deferReply({ ephemeral: true });

      await GuildSettings.findOneAndUpdate(
        { guildId },
        { guildId, aiChatChannelId: channel.id },
        { upsert: true }
      );

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle(`${ENABLE} AI Chat Enabled`)
        .setDescription(
          `Members can ask Bible and faith questions in ${channel}. ` +
          `When they include a Bible reference, I’ll check the passage before answering.` +
          minutesNote
        );

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'disable') {
      await interaction.deferReply({ ephemeral: true });

      await GuildSettings.findOneAndUpdate(
        { guildId },
        { guildId, aiChatChannelId: null },
        { upsert: true }
      );

      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setDescription(`${DISABLE} AI chat disabled for this server.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'status') {
      await interaction.deferReply({ ephemeral: true });

      const settings = await GuildSettings.findOne({ guildId });
      const access = await checkAiAccess(guildId, 'aichat');
      const channelLine = settings?.aiChatChannelId
        ? `<#${settings.aiChatChannelId}>`
        : 'Not set';

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(`${BIBLE} AI Chat Status`)
        .addFields(
          { name: 'Chat channel', value: channelLine, inline: true },
          { name: 'Access', value: access.allowed ? formatMinutes(access) : 'Out of minutes', inline: true }
        );

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
