const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { NO, PUNISHMENT, BANHAMMER, ENABLE, DANGER, RULES, MEMBER } = require('../utils/emojis');
const { getUserCases, getCaseById } = require('../utils/cases');

const ACTION_STYLES = {
  warn:       { emoji: DANGER, label: 'Warn', color: 0xFEE75C },
  removewarn: { emoji: ENABLE, label: 'Warning Removed', color: 0x57F287 },
  mute:       { emoji: PUNISHMENT, label: 'Mute', color: 0xFEE75C },
  unmute:     { emoji: ENABLE, label: 'Unmute', color: 0x57F287 },
  ban:        { emoji: BANHAMMER, label: 'Ban', color: 0xED4245 },
  unban:      { emoji: ENABLE, label: 'Unban', color: 0x57F287 }
};

function styleFor(action) {
  return ACTION_STYLES[action] || { emoji: RULES, label: action, color: 0x5865F2 };
}

function toUnix(date) {
  return Math.floor(new Date(date).getTime() / 1000);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('case')
    .setDescription("View a member's case history or look up a case by ID")
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription("Member whose case history to show (use user or case ID)")
        .setRequired(false)
    )
    .addIntegerOption(opt =>
      opt.setName('caseid')
        .setDescription('Case number to look up (use user or case ID)')
        .setMinValue(1)
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: `${NO} You need **Timeout Members** permission.`, ephemeral: true });
    }

    const user = interaction.options.getUser('user');
    const caseId = interaction.options.getInteger('caseid');

    if (!user && !caseId) {
      return interaction.reply({ content: `${NO} Provide a user, a case ID, or both.`, ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    // ---------- SINGLE CASE ----------
    if (caseId) {
      const c = await getCaseById(interaction.guild.id, caseId);
      if (!c || (user && c.targetId !== user.id)) {
        return interaction.editReply(`${NO} Case **#${caseId}** not found${user ? ` for ${user}` : ''}.`);
      }

      const style = styleFor(c.action);
      const embed = new EmbedBuilder()
        .setColor(style.color)
        .setTitle(`${style.emoji} Case #${c.caseId} — ${style.label}`)
        .addFields(
          { name: `${MEMBER} User`, value: `${c.targetTag} (\`${c.targetId}\`)`, inline: true },
          { name: 'Moderator', value: `${c.moderatorTag} (\`${c.moderatorId}\`)`, inline: true },
          { name: 'Date', value: `<t:${toUnix(c.createdAt)}:F>`, inline: true },
          { name: 'Reason', value: c.reason || 'No reason provided' }
        );

      if (c.extra?.warnId) embed.addFields({ name: 'Warning ID', value: `#${c.extra.warnId}`, inline: true });
      if (c.extra?.duration) embed.addFields({ name: 'Duration', value: `${c.extra.duration}`, inline: true });

      return interaction.editReply({ embeds: [embed] });
    }

    // ---------- USER HISTORY ----------
    const cases = await getUserCases(interaction.guild.id, user.id);
    if (!cases.length) {
      return interaction.editReply(`${user} has a clean record — no moderation cases on file.`);
    }

    const counts = cases.reduce((acc, c) => {
      acc[c.action] = (acc[c.action] || 0) + 1;
      return acc;
    }, {});
    const summary = Object.entries(counts)
      .map(([action, count]) => `${styleFor(action).emoji} ${styleFor(action).label}: **${count}**`)
      .join('  •  ');

    const RECENT_LIMIT = 12;
    const lines = cases.slice(0, RECENT_LIMIT).map(c => {
      const style = styleFor(c.action);
      const reasonShort = c.reason.length > 60 ? `${c.reason.slice(0, 60)}...` : c.reason;
      return `**#${c.caseId}** ${style.emoji} ${style.label} — ${reasonShort} — <t:${toUnix(c.createdAt)}:R>`;
    });

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setAuthor({ name: `${user.tag} — Case History`, iconURL: user.displayAvatarURL() })
      .setDescription(lines.join('\n'))
      .addFields({ name: `${MEMBER} Summary`, value: summary });

    if (cases.length > RECENT_LIMIT) {
      embed.setFooter({ text: `Showing ${RECENT_LIMIT} most recent of ${cases.length} total cases` });
    }

    return interaction.editReply({ embeds: [embed] });
  }
};
