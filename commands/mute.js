const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { NO, PUNISHMENT, COOLDOWN, PRAYING } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { logCase } = require('../utils/cases');
const { parseDuration, formatDuration } = require('../utils/duration');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Timeout (mute) a member')
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('User to mute')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('duration')
        .setDescription('e.g. 10m, 2h, 1d (max 28 days). A bare number is minutes.')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for the mute')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: `${NO} You need **Timeout Members** permission.`, ephemeral: true });
    }

    const target = interaction.options.getUser('user');
    const durationInput = interaction.options.getString('duration');
    const reason = interaction.options.getString('reason') || 'No reason provided';

    const ms = parseDuration(durationInput);
    if (!ms) {
      return interaction.reply({
        content: `${NO} Invalid duration. Try \`10m\`, \`2h\`, \`1d\` (1 minute – 28 days).`,
        ephemeral: true
      });
    }

    // Defer immediately — the fetch/timeout/DM chain below can take longer
    // than Discord's 3-second ack window, which was making mutes look like
    // they'd failed even when they went through.
    await interaction.deferReply({ ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) {
      return interaction.editReply(`${NO} User not found in this server.`);
    }
    if (!member.moderatable) {
      return interaction.editReply(`${NO} I can't mute that user (role hierarchy or permissions).`);
    }
    if (member.roles.highest.position >= interaction.member.roles.highest.position && interaction.guild.ownerId !== interaction.user.id) {
      return interaction.editReply(`${NO} You can't mute someone with an equal or higher role.`);
    }

    try {
      await member.timeout(ms, `${reason} | By: ${interaction.user.tag}`);
    } catch (err) {
      console.error('Mute failed:', err);
      return interaction.editReply(`${NO} Failed to mute that user.`);
    }

    const durationLabel = formatDuration(ms);

    try {
      await target.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xFEE75C)
            .setDescription(
              `${PUNISHMENT} **You've been muted in ${interaction.guild.name}**\n\n` +
              `${COOLDOWN} **Duration:** ${durationLabel}\n` +
              `📝 **Reason:** ${reason}\n\n` +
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
      .setDescription(`${PUNISHMENT} **${target} has been muted**`)
      .addFields(
        { name: `${COOLDOWN} Duration`, value: durationLabel, inline: true },
        { name: 'Reason', value: reason, inline: false }
      );

    await modLog(interaction.client, {
      action: 'mute',
      target,
      moderator: interaction.user,
      reason,
      guild: interaction.guild,
      extra: [
        { name: 'Duration', value: durationLabel, inline: true }
      ]
    });

    await logCase({
      guildId: interaction.guild.id,
      action: 'mute',
      target,
      moderator: interaction.user,
      reason,
      extra: { duration: durationLabel }
    });

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
