const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { moderateMessage } = require('../utils/aiChristian');
const { NO, BIBLE } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { checkAiAccess, billActiveMinute, outOfMinutesMessage } = require('../utils/aiUsage');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('aimod')
    .setDescription('Check a message for spam, abuse, or other concerns')
    .addStringOption(opt =>
      opt.setName('text')
        .setDescription('Message text to check')
        .setRequired(true)
    )
    .addUserOption(opt =>
      opt.setName('author')
        .setDescription('Who sent the message (optional)')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: `${NO} You need **Timeout Members** permission.`, ephemeral: true });
    }

    const access = await checkAiAccess(interaction.guild.id, 'aimod');
    if (!access.allowed) {
      return interaction.reply({ content: `${NO} ${outOfMinutesMessage('aimod')}`, ephemeral: true });
    }

    const text = interaction.options.getString('text');
    const author = interaction.options.getUser('author') || interaction.user;

    await interaction.deferReply({ ephemeral: true });

    let result;
    try {
      result = await moderateMessage(text, author.tag);
    } catch (err) {
      console.error('aimod failed:', err);
      return interaction.editReply(`${NO} AI moderation failed. Check the OpenAI key / logs.`);
    }

    // Only a check that actually ran costs a minute, and only one minute no
    // matter how many checks land inside it.
    await billActiveMinute(interaction.guild.id, 'aimod').catch(() => {});
    const after = await checkAiAccess(interaction.guild.id, 'aimod');

    const color =
      result.severity === 'high' ? 0xED4245 :
      result.severity === 'medium' ? 0xFEE75C :
      result.severity === 'low' ? 0x5865F2 : 0x57F287;

    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(`${BIBLE} AI Moderation Result`)
      .addFields(
        { name: 'Severity', value: result.severity || 'none', inline: true },
        { name: 'OK?', value: result.ok ? 'Yes' : 'No', inline: true },
        {
          name: 'Categories',
          value: result.categories.length ? result.categories.join(', ') : 'none',
          inline: true
        },
        { name: 'Summary', value: result.summary || '—' },
        { name: 'Suggestion', value: result.suggestion || 'No action needed' }
      )
      .setFooter({
        text: after.paid
          ? `Checked by ${interaction.user.tag}`
          : `Checked by ${interaction.user.tag} · ${after.unlimited ? 'unlimited AI Mod access' : `${after.remainingMinutes}/${after.limitMinutes} free AI Mod min left`}`
      });

    await interaction.editReply({ embeds: [embed] });

    if (result.severity === 'medium' || result.severity === 'high') {
      await modLog(interaction.client, {
        action: 'aimod',
        target: author,
        moderator: interaction.user,
        reason: `AI flag (${result.severity}): ${result.summary}`,
        guild: interaction.guild,
        extra: [
          { name: 'Categories', value: result.categories.join(', ') || 'none', inline: true },
          { name: 'Suggestion', value: result.suggestion || '—', inline: false }
        ]
      }).catch(() => {});
    }
  }
};
