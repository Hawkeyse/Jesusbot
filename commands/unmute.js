const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { NO, ENABLE } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { logCase } = require('../utils/cases');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Remove timeout from a member')
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('User to unmute')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for the unmute')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: `${NO} You need **Timeout Members** permission.`, ephemeral: true });
    }

    const target = interaction.options.getUser('user');
    const reason = interaction.options.getString('reason') || 'No reason provided';

    await interaction.deferReply({ ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) {
      return interaction.editReply(`${NO} User not found in this server.`);
    }
    if (!member.moderatable) {
      return interaction.editReply(`${NO} I can't unmute that user.`);
    }

    try {
      await member.timeout(null, `${reason} | By: ${interaction.user.tag}`);
    } catch (err) {
      console.error('Unmute failed:', err);
      return interaction.editReply(`${NO} Failed to unmute that user.`);
    }

    const embed = new EmbedBuilder()
      .setColor(0x57F287)
      .setAuthor({ name: target.tag, iconURL: target.displayAvatarURL() })
      .setDescription(`${ENABLE} **${target} has been unmuted**`)
      .addFields(
        { name: 'Reason', value: reason, inline: false }
      );

    await modLog(interaction.client, {
      action: 'unmute',
      target,
      moderator: interaction.user,
      reason,
      guild: interaction.guild
    });

    await logCase({
      guildId: interaction.guild.id,
      action: 'unmute',
      target,
      moderator: interaction.user,
      reason
    });

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
