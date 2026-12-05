const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType
} = require('discord.js');
const { NO, UNLOCK, PRAYING } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unlock')
    .setDescription('Unlock a channel')
    .addChannelOption(opt =>
      opt.setName('channel')
        .setDescription('Channel to unlock (default: current)')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for unlocking')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return interaction.reply({ content: `${NO} You need **Manage Channels** permission.`, ephemeral: true });
    }

    const channel = interaction.options.getChannel('channel') || interaction.channel;
    const reason = interaction.options.getString('reason') || 'No reason provided';

    await interaction.deferReply({ ephemeral: true });

    try {
      await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
        SendMessages: null
      }, { reason: `${reason} | By: ${interaction.user.tag}` });
    } catch (err) {
      console.error('Unlock failed:', err);
      return interaction.editReply(`${NO} Failed to unlock that channel.`);
    }

    const embed = new EmbedBuilder()
      .setColor(0x57F287)
      .setDescription(
        `${UNLOCK} Brothers and sisters, this channel is now unlocked. ` +
        `You may continue the conversation. God bless you all! ${PRAYING}`
      );

    await modLog(interaction.client, {
      action: 'unlock',
      target: `${channel.name} (${channel.id})`,
      moderator: interaction.user,
      reason,
      guild: interaction.guild
    });

    // Post the notice in the unlocked channel itself, not necessarily wherever
    // the mod ran the command from.
    await channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
