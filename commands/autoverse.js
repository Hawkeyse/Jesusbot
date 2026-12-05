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
const { FREE_FEATURE_NOTE } = require('../utils/pricingEmbed');
const { getPlan, hasPremiumAccess } = require('../utils/subscription');
const { closeSilently } = require('../utils/interactionHelpers');

const TRANSLATION_CHOICES = Object.entries(TRANSLATIONS).map(([id, t]) => ({
  name: t.name,
  value: id
}));

module.exports = {
  data: new SlashCommandBuilder()
    .setName('autoverse')
    .setDescription('Post Bible verses automatically on a schedule')
    .addSubcommand(sub =>
      sub.setName('enable')
        .setDescription('Choose where and how often verses are posted')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Channel for the verse posts')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addIntegerOption(opt =>
          opt.setName('interval')
            .setDescription('Hours between posts (default: 6)')
            .setMinValue(1)
            .setMaxValue(24)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('translation')
            .setDescription('Bible version to use (default: World English Bible)')
            .addChoices(...TRANSLATION_CHOICES)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('format')
            .setDescription('Post as text or an image (default: text)')
            .addChoices(
              { name: 'Text (embed)', value: 'text' },
              { name: 'Image (verse card)', value: 'canvas' }
            )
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
        .setDescription('Stop automatic verse posts')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show the current verse posting settings')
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
      // Auto-verse is free on every plan — no gate, no trial clock.
      const channel = interaction.options.getChannel('channel');
      const interval = interaction.options.getInteger('interval') || 6;
      const translation = interaction.options.getString('translation') || 'web';
      const format = interaction.options.getString('format') || 'text';
      const pingType = interaction.options.getString('ping') || 'none';
      const role = interaction.options.getRole('role');

      if (format === 'canvas' && !hasPremiumAccess(await getPlan(guildId))) {
        if (alreadyAcked()) return;
        return interaction.reply({
          content: '❌ Image verse cards require a Support or Support Plus plan.',
          ephemeral: true
        }).catch(() => {});
      }

      if (pingType === 'role' && !role) {
        if (alreadyAcked()) return;
        return interaction.reply({
          content: '❌ You selected **Specific role** for ping, but did not provide a role. Please choose a role.',
          ephemeral: true
        }).catch(() => {});
      }

      const cron = `0 */${interval} * * *`;
      const translationName = TRANSLATIONS[translation]?.name || 'World English Bible';

      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});

      await AutoSettings.findOneAndUpdate(
        { guildId },
        {
          guildId,
          quoteEnabled: true,
          quoteChannelId: channel.id,
          quoteIntervalHours: interval,
          quoteCron: cron,
          quoteTranslation: translation,
          quoteFormat: format,
          quotePingType: pingType,
          quotePingRoleId: pingType === 'role' && role ? role.id : null
        },
        { upsert: true }
      );

      await refreshGuildJobs(interaction.client, guildId);

      let pingInfo = 'No ping';
      if (pingType === 'everyone') pingInfo = `${MEGAPHONE} @everyone`;
      else if (pingType === 'role' && role) pingInfo = `${MEGAPHONE} ${role}`;

      const formatName = format === 'canvas' ? 'Image (verse card)' : 'Text (embed)';

      const enabledEmbed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setDescription(
          `${ENABLE} Auto-verse enabled!\n` +
          `A random Bible verse will be posted every **${interval} hour(s)** in ${channel}.\n` +
          `**Translation:** ${translationName}\n` +
          `**Format:** ${formatName}\n` +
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
        { quoteEnabled: false },
        { upsert: true }
      );
      await refreshGuildJobs(interaction.client, guildId);

      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setDescription(`${DISABLE} Auto-verse disabled.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    if (sub === 'status') {
      if (alreadyAcked()) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});
      const settings = await AutoSettings.findOne({ guildId });

      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('📖 Auto-Verse Status');

      if (!settings || !settings.quoteEnabled) {
        embed.setDescription('Auto-verse is currently **disabled**.');
      } else {
        const translationName = TRANSLATIONS[settings.quoteTranslation]?.name || settings.quoteTranslation || 'World English Bible';

        let pingValue = 'None';
        if (settings.quotePingType === 'everyone') {
          pingValue = `${MEGAPHONE} @everyone`;
        } else if (settings.quotePingType === 'role' && settings.quotePingRoleId) {
          pingValue = `${MEGAPHONE} <@&${settings.quotePingRoleId}>`;
        }

        const formatName = settings.quoteFormat === 'canvas' ? 'Image (verse card)' : 'Text (embed)';

        embed.addFields(
          { name: 'Status', value: 'Enabled', inline: true },
          { name: 'Channel', value: `<#${settings.quoteChannelId}>`, inline: true },
          { name: 'Interval', value: `Every ${settings.quoteIntervalHours || 6} hour(s)`, inline: true },
          { name: 'Translation', value: translationName, inline: true },
          { name: 'Format', value: formatName, inline: true },
          { name: 'Ping', value: pingValue, inline: true }
        );
      }

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
