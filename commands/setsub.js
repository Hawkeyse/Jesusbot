const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const Subscription = require('../models/Subscription');
const TranscriptSettings = require('../models/TranscriptSettings');
const { DEV_ID, LOG_CHANNELS } = require('../config');
const { PLAN_LABELS } = require('../utils/subscription');
const { resetAiUsage } = require('../utils/aiUsage');
const { sendLog } = require('../utils/logger');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setsub')
    .setDescription('Developer only — set a server subscription plan')
    .addStringOption(opt =>
      opt.setName('guild_id')
        .setDescription('The server (guild) ID to set the plan for')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('plan')
        .setDescription('Subscription plan')
        .setRequired(true)
        .addChoices(
          { name: '🆓 Free', value: 'free' },
          { name: '💙 Support ($4.99)', value: 'support' },
          { name: '✝️ Support Plus ($9.99)', value: 'support_plus' }
        )
    )
    .addIntegerOption(opt =>
      opt.setName('days')
        .setDescription('How many days the plan lasts (leave empty = no expiry)')
        .setMinValue(1)
        .setMaxValue(3650)
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('notes')
        .setDescription('Optional note (e.g. payment ref, buyer name)')
        .setRequired(false)
    ),

  async execute(interaction) {
    // ---------- DEV ONLY ----------
    if (interaction.user.id !== DEV_ID) {
      return interaction.reply({
        content: '❌ This command is restricted to the bot developer.',
        ephemeral: true
      });
    }

    const guildId = interaction.options.getString('guild_id').trim();
    const plan = interaction.options.getString('plan');
    const days = interaction.options.getInteger('days');
    const notes = interaction.options.getString('notes') || '';

    // Basic guild ID validation (snowflake)
    if (!/^\d{17,20}$/.test(guildId)) {
      return interaction.reply({
        content: '❌ Invalid guild ID. It should be a 17–20 digit number.',
        ephemeral: true
      });
    }

    let expiresAt = null;
    if (days && plan !== 'free') {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + days);
    }

    const sub = await Subscription.findOneAndUpdate(
      { guildId },
      {
        guildId,
        plan,
        expiresAt,
        setBy: interaction.user.id,
        notes,
        updatedAt: new Date()
      },
      { upsert: true, new: true }
    );

    // Give the new plan a clean slate of VC transcription minutes instead of
    // inheriting whatever was already used (e.g. an exhausted free-tier count).
    await TranscriptSettings.findOneAndUpdate(
      { guildId },
      { minutesUsedThisMonth: 0, usagePeriodStart: new Date() }
    ).catch(() => {});

    // Same for the per-feature AI minutes, so a server dropped back to Free
    // gets its 40 free minutes again rather than starting exhausted.
    await resetAiUsage(guildId).catch(() => {});

    // Try to resolve guild name for nicer logs
    let guildName = guildId;
    try {
      const guild = await interaction.client.guilds.fetch(guildId).catch(() => null);
      if (guild) guildName = `${guild.name} (${guildId})`;
    } catch {}

    const embed = new EmbedBuilder()
      .setColor(plan === 'free' ? 0x99AAB5 : plan === 'support' ? 0x5865F2 : 0xF1C40F)
      .setTitle('💳 Subscription Updated')
      .addFields(
        { name: 'Server', value: guildName, inline: false },
        { name: 'Plan', value: PLAN_LABELS[plan] || plan, inline: true },
        {
          name: 'Expires',
          value: expiresAt
            ? `<t:${Math.floor(expiresAt.getTime() / 1000)}:D>`
            : 'Never (manual)',
          inline: true
        },
        { name: 'Set by', value: `<@${interaction.user.id}>`, inline: true }
      );

    if (notes) {
      embed.addFields({ name: 'Notes', value: notes });
    }

    // Reply to the developer
    await interaction.reply({ embeds: [embed], ephemeral: true });

    // Also log to the transaction channel
    const logEmbed = new EmbedBuilder()
      .setColor(plan === 'free' ? 0x99AAB5 : 0x57F287)
      .setTitle('💳 Subscription Set')
      .setDescription(
        `**Server:** ${guildName}\n` +
        `**Plan:** ${PLAN_LABELS[plan] || plan}\n` +
        `**Expires:** ${expiresAt ? expiresAt.toUTCString() : 'Never'}\n` +
        `**By:** ${interaction.user.tag}` +
        (notes ? `\n**Notes:** ${notes}` : '')
      );
    sendLog(interaction.client, 'transaction', logEmbed);
  }
};
