const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { NO, BANHAMMER, PRAYING } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { logCase } = require('../utils/cases');
const { closeSilently } = require('../utils/interactionHelpers');
const { SUPPORT_SERVER_INVITE } = require('../config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Ban a member from the server')
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('User to ban')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for the ban')
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('appeal')
        .setDescription('Appeal instructions to include in the user DM (default: no appeal)')
        .setRequired(false)
    )
    .addIntegerOption(opt =>
      opt.setName('days')
        .setDescription('Delete message history (0–7 days)')
        .setMinValue(0)
        .setMaxValue(7)
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.BanMembers)) {
      return interaction.reply({ content: `${NO} You need **Ban Members** permission.`, ephemeral: true });
    }

    const target = interaction.options.getUser('user');
    const reason = interaction.options.getString('reason') || 'No reason provided';
    let appeal = interaction.options.getString('appeal') || 'none';
    const days = interaction.options.getInteger('days') ?? 0;

    if (appeal.toLowerCase() === 'none' || !appeal.trim()) {
      appeal = `Join the JesusBot Support Server and open an appeal/ticket: ${SUPPORT_SERVER_INVITE}`;
    }

    if (target.id === interaction.user.id) {
      return interaction.reply({ content: `${NO} You can't ban yourself.`, ephemeral: true });
    }
    if (target.id === interaction.client.user.id) {
      return interaction.reply({ content: `${NO} I can't ban myself.`, ephemeral: true });
    }

    // Defer immediately — member fetch + DM + the ban call itself can add up
    // to more than Discord's 3-second ack window.
    await interaction.deferReply({ ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (member) {
      if (!member.bannable) {
        return interaction.editReply(`${NO} I can't ban that user (role hierarchy or permissions).`);
      }
      if (member.roles.highest.position >= interaction.member.roles.highest.position && interaction.guild.ownerId !== interaction.user.id) {
        return interaction.editReply(`${NO} You can't ban someone with an equal or higher role.`);
      }
    }

    // DM before ban — banning removes our ability to send one
    try {
      await target.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xED4245)
            .setDescription(
              `${BANHAMMER} **You've been banned from ${interaction.guild.name}**\n\n` +
              `📝 **Reason:** ${reason}\n` +
              `📬 **Appeal:** ${appeal}\n\n` +
              `${PRAYING} *Remember that correction is part of growth. May God give you wisdom, patience, ` +
              `and understanding as you move forward. God bless you.*`
            )
        ]
      });
    } catch {
      // DMs closed — continue
    }

    try {
      await interaction.guild.members.ban(target.id, {
        reason: `${reason} | By: ${interaction.user.tag}`,
        deleteMessageSeconds: days * 24 * 60 * 60
      });
    } catch (err) {
      console.error('Ban failed:', err);
      return interaction.editReply(`${NO} Failed to ban that user.`);
    }

    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setAuthor({ name: target.tag, iconURL: target.displayAvatarURL() })
      .setDescription(`${BANHAMMER} **${target} has been banned**`)
      .addFields(
        { name: 'Appeal', value: appeal, inline: true },
        { name: 'Messages deleted', value: `${days} day(s)`, inline: true },
        { name: 'Reason', value: reason, inline: false }
      );

    await modLog(interaction.client, {
      action: 'ban',
      target,
      moderator: interaction.user,
      reason,
      guild: interaction.guild,
      extra: [
        { name: 'Appeal', value: appeal, inline: true },
        { name: 'Messages deleted', value: `${days} day(s)`, inline: true }
      ]
    });

    await logCase({
      guildId: interaction.guild.id,
      action: 'ban',
      target,
      moderator: interaction.user,
      reason,
      extra: { appeal, days }
    });

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
