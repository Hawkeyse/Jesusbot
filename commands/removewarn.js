const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { NO, ENABLE } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { logCase } = require('../utils/cases');
const { removeWarning, getActiveWarnings } = require('../utils/warnings');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('removewarn')
    .setDescription("Remove one of a member's warnings")
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('User to remove a warning from')
        .setRequired(true)
    )
    .addIntegerOption(opt =>
      opt.setName('warnid')
        .setDescription('The warning ID (see /case)')
        .setMinValue(1)
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for removing the warning')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: `${NO} You need **Timeout Members** permission.`, ephemeral: true });
    }

    const target = interaction.options.getUser('user');
    const warnId = interaction.options.getInteger('warnid');
    const reason = interaction.options.getString('reason') || 'No reason provided';

    await interaction.deferReply({ ephemeral: true });

    const warning = await removeWarning({
      guildId: interaction.guild.id,
      userId: target.id,
      warnId,
      moderatorId: interaction.user.id
    });

    if (!warning) {
      return interaction.editReply(`${NO} Warning **#${warnId}** wasn't found (or is already removed) for ${target}.`);
    }

    const activeCount = (await getActiveWarnings(interaction.guild.id, target.id)).length;

    try {
      await target.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0x57F287)
            .setDescription(
              `${ENABLE} **Warning #${warnId} has been removed from your record in ${interaction.guild.name}**\n\n` +
              `📝 **Reason:** ${reason}`
            )
        ]
      });
    } catch {
      // DMs closed — continue
    }

    const embed = new EmbedBuilder()
      .setColor(0x57F287)
      .setAuthor({ name: target.tag, iconURL: target.displayAvatarURL() })
      .setDescription(`${ENABLE} **Warning #${warnId} removed for ${target}**`)
      .addFields(
        { name: 'Remaining active warnings', value: `${activeCount}`, inline: true },
        { name: 'Reason', value: reason, inline: false }
      );

    await modLog(interaction.client, {
      action: 'removewarn',
      target,
      moderator: interaction.user,
      reason,
      guild: interaction.guild,
      extra: [{ name: 'Warning ID', value: `#${warnId}`, inline: true }]
    });

    await logCase({
      guildId: interaction.guild.id,
      action: 'removewarn',
      target,
      moderator: interaction.user,
      reason,
      extra: { warnId }
    });

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
