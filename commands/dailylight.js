const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require('discord.js');
const AutoSettings = require('../models/AutoSettings');
const { refreshGuildJobs } = require('../utils/scheduler');
const { ENABLE, DISABLE, MEGAPHONE } = require('../utils/emojis');
const { TRANSLATIONS } = require('../utils/bible');
const { COLORS } = require('../utils/dailyLightCard');
const { closeSilently } = require('../utils/interactionHelpers');

const TRANSLATION_CHOICES = Object.entries(TRANSLATIONS).map(([id, translation]) => ({
  name: translation.name,
  value: id
}));

const COLOR_CHOICES = [
  { name: 'Random color', value: 'random' },
  ...COLORS.map(color => ({
    name: color.charAt(0).toUpperCase() + color.slice(1),
    value: color
  }))
];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('dailylight')
    .setDescription('Post a powerful daily Bible light card automatically')
    .addSubcommand(sub =>
      sub.setName('enable')
        .setDescription('Configure Daily Light posts')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Channel for Daily Light posts')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addIntegerOption(opt =>
          opt.setName('interval')
            .setDescription('Hours between posts (default: 24)')
            .setMinValue(1)
            .setMaxValue(24)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('translation')
            .setDescription('Bible translation (default: World English Bible)')
            .addChoices(...TRANSLATION_CHOICES)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('format')
            .setDescription('Post as text or an image card')
            .addChoices(
              { name: 'Image card', value: 'canvas' },
              { name: 'Text embed', value: 'text' }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('color')
            .setDescription('Card color, or random')
            .addChoices(...COLOR_CHOICES)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('ping')
            .setDescription('Who to mention with each post')
            .addChoices(
              { name: 'None', value: 'none' },
              { name: '@everyone', value: 'everyone' },
              { name: 'Specific role', value: 'role' }
            )
            .setRequired(false)
        )
        .addRoleOption(opt =>
          opt.setName('role')
            .setDescription('Role to mention when ping is Specific role')
            .setRequired(false)
        )
    )
    .addSubcommand(sub => sub.setName('disable').setDescription('Stop Daily Light posts'))
    .addSubcommand(sub => sub.setName('status').setDescription('Show Daily Light settings')),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '❌ You need Manage Server permission.', ephemeral: true }).catch(() => {});
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'enable') {
      const channel = interaction.options.getChannel('channel');
      const interval = interaction.options.getInteger('interval') || 24;
      const translation = interaction.options.getString('translation') || 'web';
      const format = interaction.options.getString('format') || 'canvas';
      const color = interaction.options.getString('color') || 'random';
      const pingType = interaction.options.getString('ping') || 'none';
      const role = interaction.options.getRole('role');

      if (pingType === 'role' && !role) {
        return interaction.reply({
          content: '❌ You selected **Specific role** but did not provide a role.',
          ephemeral: true
        }).catch(() => {});
      }

      await interaction.deferReply({ ephemeral: true }).catch(() => {});

      await AutoSettings.findOneAndUpdate(
        { guildId },
        {
          guildId,
          dailyLightEnabled: true,
          dailyLightChannelId: channel.id,
          dailyLightIntervalHours: interval,
          dailyLightCron: interval >= 24 ? '0 8 * * *' : `0 */${interval} * * *`,
          dailyLightTranslation: translation,
          dailyLightFormat: format,
          dailyLightColor: color,
          dailyLightPingType: pingType,
          dailyLightPingRoleId: pingType === 'role' && role ? role.id : null
        },
        { upsert: true }
      );

      await refreshGuildJobs(interaction.client, guildId);

      let pingInfo = 'No ping';
      if (pingType === 'everyone') pingInfo = `${MEGAPHONE} @everyone`;
      if (pingType === 'role' && role) pingInfo = `${MEGAPHONE} ${role}`;

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setDescription(
          `${ENABLE} Daily Light enabled!\n` +
          `A powerful Bible verse will be posted every **${interval} hour(s)** in ${channel}.\n` +
          `**Translation:** ${TRANSLATIONS[translation]?.name || 'World English Bible'}\n` +
          `**Format:** ${format === 'canvas' ? 'Image card' : 'Text embed'}\n` +
          `**Color:** ${color === 'random' ? 'Random' : color.charAt(0).toUpperCase() + color.slice(1)}\n` +
          `**Ping:** ${pingInfo}`
        );

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'disable') {
      await interaction.deferReply({ ephemeral: true }).catch(() => {});
      await AutoSettings.findOneAndUpdate({ guildId }, { dailyLightEnabled: false }, { upsert: true });
      await refreshGuildJobs(interaction.client, guildId);
      await interaction.channel.send({
        embeds: [new EmbedBuilder().setColor(0xFEE75C).setDescription(`${DISABLE} Daily Light disabled.`)]
      });
      return closeSilently(interaction);
    }

    await interaction.deferReply({ ephemeral: true }).catch(() => {});
    const settings = await AutoSettings.findOne({ guildId });
    const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('✝️ Daily Light Status');

    if (!settings || !settings.dailyLightEnabled) {
      embed.setDescription('Daily Light is currently **disabled**.');
    } else {
      let pingValue = 'None';
      if (settings.dailyLightPingType === 'everyone') pingValue = `${MEGAPHONE} @everyone`;
      if (settings.dailyLightPingType === 'role' && settings.dailyLightPingRoleId) pingValue = `${MEGAPHONE} <@&${settings.dailyLightPingRoleId}>`;

      embed.addFields(
        { name: 'Status', value: 'Enabled', inline: true },
        { name: 'Channel', value: `<#${settings.dailyLightChannelId}>`, inline: true },
        { name: 'Interval', value: `Every ${settings.dailyLightIntervalHours || 24} hour(s)`, inline: true },
        { name: 'Translation', value: TRANSLATIONS[settings.dailyLightTranslation]?.name || settings.dailyLightTranslation || 'World English Bible', inline: true },
        { name: 'Format', value: settings.dailyLightFormat === 'canvas' ? 'Image card' : 'Text embed', inline: true },
        { name: 'Color', value: settings.dailyLightColor === 'random' ? 'Random' : settings.dailyLightColor, inline: true },
        { name: 'Ping', value: pingValue, inline: true }
      );
    }

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
