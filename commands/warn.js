const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { NO, PRAYING, DANGER } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { logCase } = require('../utils/cases');
const { addWarning, getActiveWarnings } = require('../utils/warnings');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Warn a member')
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('User to warn')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for the warning')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: `${NO} You need **Timeout Members** permission.`, ephemeral: true });
    }

    const target = interaction.options.getUser('user');
    const reason = interaction.options.getString('reason') || 'No reason provided';

    if (target.id === interaction.user.id) {
      return interaction.reply({ content: `${NO} You can't warn yourself.`, ephemeral: true });
    }
    if (target.bot) {
      return interaction.reply({ content: `${NO} You can't warn a bot.`, ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    const warning = await addWarning({
      guildId: interaction.guild.id,
      userId: target.id,
      moderatorId: interaction.user.id,
      reason
    });

    const activeCount = (await getActiveWarnings(interaction.guild.id, target.id)).length;

    try {
      await target.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xFEE75C)
            .setDescription(
              `${DANGER} **You've been warned in ${interaction.guild.name}**\n\n` +
              `📝 **Reason:** ${reason}\n` +
              `**Warning ID:** #${warning.warnId}\n\n` +
              `${PRAYING} *Remember that correction is part of growth. May God give you wisdom, patience, ` +
              `and understanding as you move forward. God bless you.*`
            )
        ]
      });
    } catch {
      // DMs closed — continue
    }

    const embed = new EmbedBuilder()
      .setColor(0xFEE75C)
      .setAuthor({ name: target.tag, iconURL: target.displayAvatarURL() })
      .setDescription(`${DANGER} **${target} has been warned**`)
      .addFields(
        { name: 'Warning ID', value: `#${warning.warnId}`, inline: true },
        { name: 'Active warnings', value: `${activeCount}`, inline: true },
        { name: 'Reason', value: reason, inline: false }
      );

    await modLog(interaction.client, {
      action: 'warn',
      target,
      moderator: interaction.user,
      reason,
      guild: interaction.guild,
      extra: [{ name: 'Warning ID', value: `#${warning.warnId}`, inline: true }]
    });

    await logCase({
      guildId: interaction.guild.id,
      action: 'warn',
      target,
      moderator: interaction.user,
      reason,
      extra: { warnId: warning.warnId }
    });

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
