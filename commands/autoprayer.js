const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require('discord.js');
const AutoSettings = require('../models/AutoSettings');
const { refreshGuildJobs } = require('../utils/scheduler');
const { ENABLE, DISABLE } = require('../utils/emojis');
const { FREE_FEATURE_NOTE } = require('../utils/pricingEmbed');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('autoprayer')
    .setDescription('Schedule prayers to post automatically')
    .addSubcommand(sub =>
      sub.setName('enable')
        .setDescription('Choose where and when prayers are posted')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Channel for the prayer posts')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName('time')
            .setDescription('Daily post time in UTC (default: 08:00; ignored if interval is set)')
            .setRequired(false)
        )
        .addIntegerOption(opt =>
          opt.setName('interval')
            .setDescription('Post every 1–24 hours instead of once a day')
            .setMinValue(1)
            .setMaxValue(24)
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('disable')
        .setDescription('Stop automatic prayer posts')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show the current prayer schedule')
    ),

  async execute(interaction) {
    // Guards every ack against a duplicate InteractionCreate delivery (rare
    // gateway resend) trying to reply/defer twice, which surfaces as
    // DiscordAPIError[40060]: Interaction has already been acknowledged.
    const alreadyAcked = () => interaction.deferred || interaction.replied;

    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      if (alreadyAcked()) return;
      return interaction.reply({ content: '❌ You need Manage Server permission.', ephemeral: true }).catch(() => {});
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'enable') {
      // Auto-prayer is free on every plan — no gate, no trial clock.
      const channel = interaction.options.getChannel('channel');
      let time = interaction.options.getString('time') || '08:00';
      const interval = interaction.options.getInteger('interval');

      // Validate HH:MM
      const match = time.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
      if (!match) {
        if (alreadyAcked()) return;
        return interaction.reply({ content: '❌ Invalid time. Use HH:MM in 24-hour format (e.g. 08:00 or 14:30).', ephemeral: true }).catch(() => {});
      }
      const hour = parseInt(match[1], 10);
      const minute = parseInt(match[2], 10);
      const cron = interval ? `0 */${interval} * * *` : `${minute} ${hour} * * *`;

      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});

      await AutoSettings.findOneAndUpdate(
        { guildId },
        {
          guildId,
          prayerEnabled: true,
          prayerChannelId: channel.id,
          prayerTime: time,
          prayerCron: cron,
          prayerIntervalHours: interval || null
        },
        { upsert: true }
      );

      await refreshGuildJobs(interaction.client, guildId);

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setDescription(`${ENABLE} Auto-prayer enabled!\nPosted ${interval ? `every **${interval} hour(s)**` : `daily at **${time} UTC**`} in ${channel}.${FREE_FEATURE_NOTE}`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'disable') {
      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});

      await AutoSettings.findOneAndUpdate(
        { guildId },
        { prayerEnabled: false },
        { upsert: true }
      );
      await refreshGuildJobs(interaction.client, guildId);

      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setDescription(`${DISABLE} Auto-prayer disabled.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'status') {
      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});
      const settings = await AutoSettings.findOne({ guildId });

      const embed = new EmbedBuilder().setColor(0x57F287).setTitle('🙏 Auto-Prayer Status');

      if (!settings || !settings.prayerEnabled) {
        embed.setDescription('Auto-prayer is currently **disabled**.');
      } else {
        embed.addFields(
          { name: 'Status', value: 'Enabled', inline: true },
          { name: 'Channel', value: `<#${settings.prayerChannelId}>`, inline: true },
          { name: settings.prayerIntervalHours ? 'Interval' : 'Time (UTC)', value: settings.prayerIntervalHours ? `Every ${settings.prayerIntervalHours} hour(s)` : (settings.prayerTime || '08:00'), inline: true }
        );
      }

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
