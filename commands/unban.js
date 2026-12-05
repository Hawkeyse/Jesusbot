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
    .setName('unban')
    .setDescription('Unban a user from the server')
    .addStringOption(opt =>
      opt.setName('userid')
        .setDescription('Discord ID of the banned user')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for the unban')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.BanMembers)) {
      return interaction.reply({ content: `${NO} You need **Ban Members** permission.`, ephemeral: true });
    }

    const userId = interaction.options.getString('userid').trim();
    const reason = interaction.options.getString('reason') || 'No reason provided';

    if (!/^\d{17,20}$/.test(userId)) {
      return interaction.reply({ content: `${NO} Invalid user ID.`, ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      await interaction.guild.members.unban(userId, `${reason} | By: ${interaction.user.tag}`);
    } catch (err) {
      return interaction.editReply(`${NO} Could not unban. User may not be banned or ID is wrong.`);
    }

    let tag = userId;
    let avatarURL = null;
    try {
      const user = await interaction.client.users.fetch(userId);
      tag = user.tag;
      avatarURL = user.displayAvatarURL();
    } catch {}

    const embed = new EmbedBuilder()
      .setColor(0x57F287)
      .setAuthor({ name: tag, iconURL: avatarURL || undefined })
      .setDescription(`${ENABLE} **${tag}** has been unbanned`)
      .addFields(
        { name: 'User ID', value: `\`${userId}\``, inline: true },
        { name: 'Reason', value: reason, inline: false }
      );

    await modLog(interaction.client, {
      action: 'unban',
      target: `${tag} (${userId})`,
      moderator: interaction.user,
      reason,
      guild: interaction.guild
    });

    await logCase({
      guildId: interaction.guild.id,
      action: 'unban',
      target: { id: userId, tag },
      moderator: interaction.user,
      reason
    });

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
