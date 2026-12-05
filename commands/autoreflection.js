const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require('discord.js');
const AutoSettings = require('../models/AutoSettings');
const { refreshGuildJobs } = require('../utils/scheduler');
const { ENABLE, DISABLE, NO, MEGAPHONE } = require('../utils/emojis');
const { FREE_FEATURE_NOTE } = require('../utils/pricingEmbed');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('autoreflection')
    .setDescription('Schedule faith questions to post automatically')
    .addSubcommand(sub =>
      sub.setName('enable')
        .setDescription('Choose where and when questions are posted')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Channel for the reflection questions')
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
        .addStringOption(opt =>
          opt.setName('ping')
            .setDescription('Who to mention with each post (default: no one)')
            .addChoices(
              { name: 'None (no ping)', value: 'none' },
              { name: '@everyone', value: 'everyone' },
              { name: 'Specific role', value: 'role' }
            )
            .setRequired(false)
        )
        .addRoleOption(opt =>
          opt.setName('role')
            .setDescription('Role to mention when ping is set to Specific role')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('disable')
        .setDescription('Stop automatic reflection questions')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show the current reflection schedule')
    ),

  async execute(interaction) {
    // Guards every ack against a duplicate InteractionCreate delivery (rare
    // gateway resend) trying to reply/defer twice, which surfaces as
    // DiscordAPIError[40060]: Interaction has already been acknowledged.
    const alreadyAcked = () => interaction.deferred || interaction.replied;

    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      if (alreadyAcked()) return;
      return interaction.reply({ content: `${NO} You need Manage Server permission.`, ephemeral: true }).catch(() => {});
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'enable') {
      // Auto-reflection is free on every plan — no gate, no trial clock.
      const channel = interaction.options.getChannel('channel');
      const time = interaction.options.getString('time') || '08:00';
      const interval = interaction.options.getInteger('interval');
      const pingType = interaction.options.getString('ping') || 'none';
      const role = interaction.options.getRole('role');

      const match = time.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
      if (!match) {
        if (alreadyAcked()) return;
        return interaction.reply({ content: `${NO} Invalid time. Use HH:MM in 24-hour format (e.g. 08:00 or 14:30).`, ephemeral: true }).catch(() => {});
      }
      if (pingType === 'role' && !role) {
        if (alreadyAcked()) return;
        return interaction.reply({
          content: `${NO} You selected **Specific role** for ping, but did not provide a role. Please choose a role.`,
          ephemeral: true
        }).catch(() => {});
      }

      const hour = parseInt(match[1], 10);
      const minute = parseInt(match[2], 10);
      const cronExpr = interval ? `0 */${interval} * * *` : `${minute} ${hour} * * *`;

      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});

      await AutoSettings.findOneAndUpdate(
        { guildId },
        {
          guildId,
          reflectionEnabled: true,
          reflectionChannelId: channel.id,
          reflectionTime: time,
          reflectionCron: cronExpr,
          reflectionIntervalHours: interval || null,
          reflectionPingType: pingType,
          reflectionPingRoleId: pingType === 'role' && role ? role.id : null
        },
        { upsert: true }
      );

      await refreshGuildJobs(interaction.client, guildId);

      let pingInfo = 'No ping';
      if (pingType === 'everyone') pingInfo = `${MEGAPHONE} @everyone`;
      else if (pingType === 'role' && role) pingInfo = `${MEGAPHONE} ${role}`;

      const enabledEmbed = new EmbedBuilder()
        .setColor(0x57F287)
        .setDescription(
          `${ENABLE} Auto-reflection enabled!\n` +
          `A faith question will be posted ${interval ? `every **${interval} hour(s)**` : `daily at **${time} UTC**`} in ${channel}.\n` +
          `**Ping:** ${pingInfo}${FREE_FEATURE_NOTE}`
        );

      await interaction.channel.send({ embeds: [enabledEmbed] });
      return closeSilently(interaction);
    }

    if (sub === 'disable') {
      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});

      await AutoSettings.findOneAndUpdate(
        { guildId },
        { reflectionEnabled: false },
        { upsert: true }
      );
      await refreshGuildJobs(interaction.client, guildId);

      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setDescription(`${DISABLE} Auto-reflection disabled.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'status') {
      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});
      const settings = await AutoSettings.findOne({ guildId });

      const embed = new EmbedBuilder().setColor(0x57F287).setTitle('💭 Auto-Reflection Status');

      if (!settings || !settings.reflectionEnabled) {
        embed.setDescription('Auto-reflection is currently **disabled**.');
      } else {
        let pingValue = 'None';
        if (settings.reflectionPingType === 'everyone') {
          pingValue = `${MEGAPHONE} @everyone`;
        } else if (settings.reflectionPingType === 'role' && settings.reflectionPingRoleId) {
          pingValue = `${MEGAPHONE} <@&${settings.reflectionPingRoleId}>`;
        }

        embed.addFields(
          { name: 'Status', value: 'Enabled', inline: true },
          { name: 'Channel', value: `<#${settings.reflectionChannelId}>`, inline: true },
          { name: settings.reflectionIntervalHours ? 'Interval' : 'Time (UTC)', value: settings.reflectionIntervalHours ? `Every ${settings.reflectionIntervalHours} hour(s)` : (settings.reflectionTime || '08:00'), inline: true },
          { name: 'Ping', value: pingValue, inline: true }
        );
      }

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
