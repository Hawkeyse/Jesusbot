const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType
} = require('discord.js');
const { NO, LOCK, PRAYING } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lock')
    .setDescription('Lock a channel (prevent @everyone from sending messages)')
    .addChannelOption(opt =>
      opt.setName('channel')
        .setDescription('Channel to lock (default: current)')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for locking')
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
        SendMessages: false
      }, { reason: `${reason} | By: ${interaction.user.tag}` });
    } catch (err) {
      console.error('Lock failed:', err);
      return interaction.editReply(`${NO} Failed to lock that channel.`);
    }

    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setDescription(
        `${LOCK} Brothers and sisters, this channel is currently locked.\n` +
        `Please check back later. God bless you. ${PRAYING}`
      );

    await modLog(interaction.client, {
      action: 'lock',
      target: `${channel.name} (${channel.id})`,
      moderator: interaction.user,
      reason,
      guild: interaction.guild
    });

    // Post the notice in the locked channel itself, not necessarily wherever
    // the mod ran the command from.
    await channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
