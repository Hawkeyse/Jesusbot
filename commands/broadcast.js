const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  ChannelType,
  PermissionFlagsBits
} = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const { DEV_ID } = require('../config');

const ANNOUNCEMENT_TYPES = {
  update: { title: '🆕 Jesus Bot update', color: 0x5865F2 },
  news: { title: '📰 News', color: 0x5865F2 },
  greeting: { title: '👋 Greetings', color: 0x57F287 },
  changelog: { title: '🛠️ Changelog', color: 0x57F287 },
  announcement: { title: '📣 Announcement', color: 0xF1C40F }
};

function isBroadcastTextChannel(candidate) {
  return candidate != null &&
    [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(candidate.type);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('broadcast')
    .setDescription('Configure server announcements or send an owner broadcast')
    .addSubcommand(sub =>
      sub.setName('set-channel')
        .setDescription('Choose where this server receives bot-wide announcements')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Where to post (defaults to #general or another available channel)')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('clear-channel')
        .setDescription('Opt this server out of bot-wide announcements')
    )
    .addSubcommand(sub =>
      sub.setName('send')
        .setDescription('Owner only — preview and send an announcement')
        .addStringOption(opt =>
          opt.setName('type')
            .setDescription('Announcement category')
            .setRequired(true)
            .addChoices(
              { name: 'Update', value: 'update' },
              { name: 'News', value: 'news' },
              { name: 'Greeting', value: 'greeting' },
              { name: 'Changelog', value: 'changelog' },
              { name: 'General announcement', value: 'announcement' }
            )
        )
        .addStringOption(opt =>
          opt.setName('message')
            .setDescription('The main message')
            .setMaxLength(2500)
            .setRequired(true)
        )
        .addAttachmentOption(opt =>
          opt.setName('image')
            .setDescription('Optional image to include with the announcement')
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('title')
            .setDescription('Optional custom title')
            .setMaxLength(100)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('added')
            .setDescription('Optional: what was added')
            .setMaxLength(800)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('improved')
            .setDescription('Optional: what was improved or fixed')
            .setMaxLength(800)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('removed')
            .setDescription('Optional: what was removed')
            .setMaxLength(800)
            .setRequired(false)
        )
    ),

  isBroadcastTextChannel,

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();

    if (subcommand !== 'send') {
      if (!interaction.guild) {
        return interaction.reply({ content: 'This setup command must be used in a server.', ephemeral: true });
      }
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'You need Manage Server permission to configure this server.', ephemeral: true });
      }

      if (subcommand === 'set-channel') {
        const botMember = await interaction.guild.members.fetchMe();
        let channel = interaction.options.getChannel('channel');
        let autoSelected = false;
        if (!channel) {
          const channels = await interaction.guild.channels.fetch();
          const eligibleChannels = channels.filter(candidate =>
            isBroadcastTextChannel(candidate) &&
            !candidate.nsfw &&
            candidate.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages)
          );
          channel = eligibleChannels.find(candidate => candidate.name.toLowerCase() === 'general');
          if (!channel && eligibleChannels.size) {
            channel = eligibleChannels.random();
          }
          if (!channel) {
            return interaction.reply({
              content: 'I could not find a text channel where I can post. Please choose one with `/broadcast set-channel channel`.',
              ephemeral: true
            });
          }
          autoSelected = true;
        }

        if (!channel.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages)) {
          return interaction.reply({ content: `I need permission to send messages in ${channel}.`, ephemeral: true });
        }

        await GuildSettings.findOneAndUpdate(
          { guildId: interaction.guild.id },
          {
            guildId: interaction.guild.id,
            announcementChannelId: channel.id,
            announcementOptOut: false
          },
          { upsert: true, new: true }
        );
        return interaction.reply({
          content: autoSelected
            ? `Bot-wide announcements will be posted in ${channel} (auto-selected${channel.name.toLowerCase() === 'general' ? ' as the general channel' : ''}).`
            : `Bot-wide announcements will be posted in ${channel}.`,
          ephemeral: true
        });
      }

      await GuildSettings.findOneAndUpdate(
        { guildId: interaction.guild.id },
        {
          guildId: interaction.guild.id,
          announcementChannelId: null,
          announcementOptOut: true
        },
        { upsert: true, new: true }
      );
      return interaction.reply({ content: 'This server opted out of bot-wide announcements.', ephemeral: true });
    }

    if (interaction.user.id !== DEV_ID) {
      return interaction.reply({ content: 'This command is restricted to the bot owner.', ephemeral: true });
    }

    const guilds = [...interaction.client.guilds.cache.values()];
    const guildIds = guilds.map(guild => guild.id);
    const settings = await GuildSettings.find({ guildId: { $in: guildIds } })
      .select('guildId announcementChannelId announcementOptOut')
      .lean();
    const settingsByGuild = new Map(settings.map(setting => [setting.guildId, setting]));
    const targets = guilds
      .filter(guild => !settingsByGuild.get(guild.id)?.announcementOptOut)
      .map(guild => ({
        guildId: guild.id,
        announcementChannelId: settingsByGuild.get(guild.id)?.announcementChannelId || null
      }));

    if (!targets.length) {
      return interaction.reply({
        content: 'There are no servers available to receive this broadcast.',
        ephemeral: true
      });
    }

    const type = interaction.options.getString('type', true);
    const message = interaction.options.getString('message', true);
    const image = interaction.options.getAttachment('image');
    const config = ANNOUNCEMENT_TYPES[type];

    await interaction.deferReply({ ephemeral: true });

    let imageBuffer = null;
    let imageName = null;
    if (image) {
      if (!image.contentType?.startsWith('image/')) {
        return interaction.editReply({ content: 'Please attach an image file.' });
      }
      if (image.size > 8 * 1024 * 1024) {
        return interaction.editReply({ content: 'Images must be 8 MB or smaller.' });
      }

      try {
        const response = await fetch(image.url, { signal: AbortSignal.timeout(10_000) });
        if (!response.ok) throw new Error(`Image fetch failed with HTTP ${response.status}`);
        imageBuffer = Buffer.from(await response.arrayBuffer());
      } catch (error) {
        console.error('[broadcast] Could not download announcement image:', error.message);
        return interaction.editReply({ content: 'I could not read that image. Please try attaching it again.' });
      }
      imageName = image.name.replace(/[^\w.-]/g, '_') || 'announcement-image.png';
    }

    const embed = new EmbedBuilder()
      .setColor(config.color)
      .setTitle(interaction.options.getString('title') || config.title)
      .setDescription(message);
    if (imageBuffer) embed.setImage(`attachment://${imageName}`);

    for (const [option, label] of [
      ['added', 'Added'],
      ['improved', 'Improved / Fixed'],
      ['removed', 'Removed']
    ]) {
      const value = interaction.options.getString(option);
      if (value) embed.addFields({ name: label, value, inline: false });
    }

    const confirmId = `broadcast-confirm-${interaction.id}`;
    const cancelId = `broadcast-cancel-${interaction.id}`;
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(confirmId).setLabel(`Send to ${targets.length} servers`).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(cancelId).setLabel('Cancel').setStyle(ButtonStyle.Secondary)
    );
    await interaction.editReply({
      embeds: [embed],
      components: [row],
      files: imageBuffer ? [new AttachmentBuilder(imageBuffer, { name: imageName })] : []
    });
    const previewMessage = await interaction.fetchReply();

    let confirmation;
    try {
      confirmation = await previewMessage.awaitMessageComponent({
        time: 60_000,
        filter: component => component.user.id === DEV_ID &&
          (component.customId === confirmId || component.customId === cancelId)
      });
    } catch (error) {
      if (error.code !== 'InteractionCollectorError') throw error;
      return interaction.editReply({
        content: 'Preview expired. Nothing was sent.',
        embeds: [],
        components: []
      });
    }

    if (confirmation.customId === cancelId) {
      await confirmation.deferUpdate();
      return interaction.editReply({ content: 'Broadcast cancelled.', embeds: [], components: [] });
    }

    await confirmation.deferUpdate();
    await interaction.editReply({ content: 'Sending to servers…', embeds: [], components: [] });

    let sent = 0;
    let failed = 0;
    let skipped = 0;

    async function sendToServer(target) {
      const guild = interaction.client.guilds.cache.get(target.guildId);
      if (!guild) {
        skipped++;
        return;
      }

      let botMember;
      try {
        botMember = await guild.members.fetchMe();
      } catch (error) {
        failed++;
        console.error(`[broadcast] Could not fetch bot member for guild ${target.guildId}:`, error.message);
        return;
      }

      const canSend = candidate =>
        candidate?.isTextBased() &&
        typeof candidate.send === 'function' &&
        candidate.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages);

      let channels = guild.channels.cache;
      try {
        channels = await guild.channels.fetch();
      } catch (error) {
        console.error(`[broadcast] Could not fetch channels for guild ${target.guildId}:`, error.message);
      }

      const eligibleChannels = [...channels.values()].filter(candidate =>
        isBroadcastTextChannel(candidate) &&
        !candidate.nsfw &&
        canSend(candidate)
      );
      const preferredChannel = target.announcementChannelId
        ? channels.get(target.announcementChannelId) || guild.channels.cache.get(target.announcementChannelId)
        : null;
      const candidateChannels = [];
      const addCandidate = candidate => {
        if (canSend(candidate) && !candidateChannels.some(channel => channel.id === candidate.id)) {
          candidateChannels.push(candidate);
        }
      };

      addCandidate(preferredChannel);
      addCandidate(eligibleChannels.find(candidate => candidate.name.toLowerCase() === 'general'));

      const remainingChannels = eligibleChannels.filter(candidate =>
        !candidateChannels.some(channel => channel.id === candidate.id)
      );
      while (remainingChannels.length) {
        const index = Math.floor(Math.random() * remainingChannels.length);
        candidateChannels.push(remainingChannels.splice(index, 1)[0]);
      }

      if (!candidateChannels.length) {
        skipped++;
        console.warn(`[broadcast] No sendable text channel found for guild ${target.guildId}`);
        return;
      }

      for (const channel of candidateChannels) {
        try {
          await channel.send({
            embeds: [embed],
            files: imageBuffer ? [new AttachmentBuilder(imageBuffer, { name: imageName })] : [],
            allowedMentions: { parse: [] }
          });
          sent++;
          return;
        } catch (error) {
          console.error(
            `[broadcast] Could not send to channel ${channel.id} in guild ${target.guildId}:`,
            error.message
          );
        }
      }

      failed++;
    }

    for (let index = 0; index < targets.length; index += 5) {
      await Promise.all(targets.slice(index, index + 5).map(sendToServer));
    }

    return interaction.editReply({
      content: `Broadcast complete: sent to ${sent} server(s), skipped ${skipped}, failed ${failed}.`,
      embeds: [],
      components: []
    });
  }
};
