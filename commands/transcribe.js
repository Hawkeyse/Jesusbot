const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType
} = require('discord.js');
const TranscriptSettings = require('../models/TranscriptSettings');
const { startSession, stopSession, getSession } = require('../utils/voiceSession');
const { NO, ENABLE, DISABLE, MIC, IN, OUT } = require('../utils/emojis');
const { getUsage } = require('../utils/transcribeUsage');
const { buildPricingRow } = require('../utils/pricingEmbed');
const { isFfmpegAvailable } = require('../utils/ffmpegCheck');
const { closeSilently } = require('../utils/interactionHelpers');
const {
  createTranscriptionCallbacks,
  finalizeAndPost,
  resolveDisplayName
} = require('../utils/voiceTranscription');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('transcribe')
    .setDescription('Create a transcript and AI summary of a voice session')
    .addSubcommand(sub =>
      sub.setName('setup')
        .setDescription('Choose where transcripts and summaries are posted')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Channel for transcripts and summaries')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('start')
        .setDescription('Join your voice channel and start transcribing')
    )
    .addSubcommand(sub =>
      sub.setName('stop')
        .setDescription('Stop and post the transcript and AI summary')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show the current transcription status')
    )
    .addSubcommand(sub =>
      sub.setName('announce')
        .setDescription('Choose whether to post speaker names during transcription')
        .addBooleanOption(opt =>
          opt.setName('enabled')
            .setDescription('Turn speaker announcements on or off')
            .setRequired(true)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    // ---------- SETUP ----------
    if (sub === 'setup') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: `${NO} You need Manage Server permission to do that.`, ephemeral: true });
      }
      const channel = interaction.options.getChannel('channel');

      await interaction.deferReply({ ephemeral: true });

      await TranscriptSettings.findOneAndUpdate(
        { guildId: interaction.guild.id },
        { guildId: interaction.guild.id, transcriptChannelId: channel.id },
        { upsert: true }
      );

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setDescription(`${ENABLE} Transcript channel set to ${channel}.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    // ---------- ANNOUNCE TOGGLE ----------
    if (sub === 'announce') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: `${NO} You need Manage Server permission to do that.`, ephemeral: true });
      }
      const enabled = interaction.options.getBoolean('enabled');

      const settings = await TranscriptSettings.findOneAndUpdate(
        { guildId: interaction.guild.id },
        { announceSpeakers: enabled },
        { new: true }
      );

      if (!settings) {
        return interaction.reply({
          content: '⚠️ No transcript channel has been set.\nPlease set one first using `/transcribe setup`.',
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(enabled ? 0x57F287 : 0xFEE75C)
        .setDescription(
          enabled
            ? `${ENABLE} Live speaker announcements turned on.`
            : `${DISABLE} Live speaker announcements turned off.`
        );

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    // ---------- START ----------
    if (sub === 'start') {
      if (!isFfmpegAvailable()) {
        return interaction.reply({
          content:
            `${NO} Transcription is unavailable right now — the audio converter (ffmpeg) isn't installed ` +
            `correctly on this bot's host.\nAsk the bot owner to run \`npm install\` fresh **on the host itself** ` +
            `(not copy \`node_modules\` from another machine/OS), then try again.`,
          ephemeral: true
        });
      }

      const settings = await TranscriptSettings.findOne({ guildId: interaction.guild.id });
      if (!settings) {
        return interaction.reply({
          content: '⚠️ No transcript channel has been set.\nPlease set one first using `/transcribe setup`.',
          ephemeral: true
        });
      }

      const voiceChannel = interaction.member.voice.channel;
      if (!voiceChannel) {
        return interaction.reply({ content: `${NO} You need to be in a voice channel first.`, ephemeral: true });
      }

      if (getSession(interaction.guild.id)) {
        return interaction.reply({ content: '⚠️ A transcription is already in progress in this server.', ephemeral: true });
      }

      const usage = await getUsage(interaction.guild.id);
      if (usage.remainingMinutes <= 0) {
        const isFree = usage.plan === 'free';
        return interaction.reply({
          content:
            `${NO} **Transcription minutes exhausted.** This server has used all **${usage.limitMinutes} min** of VC transcription ` +
            (isFree
              ? `included in the Free plan. Free minutes are a one-time allowance and won't refill on their own — `
              : `for this billing period. `) +
            `upgrade below to keep transcribing.`,
          components: [buildPricingRow()],
          ephemeral: true
        });
      }

      const textChannel = interaction.channel;
      const guild = interaction.guild;
      const guildId = interaction.guild.id;

      const transcriptChannel = await guild.channels.fetch(settings.transcriptChannelId).catch(() => null);
      const liveChannel = transcriptChannel || textChannel;

      await interaction.deferReply({ ephemeral: true });

      const callbacks = createTranscriptionCallbacks({
        guild,
        liveChannel,
        transcriptChannel,
        settings,
        sessionType: 'transcribe',
        commandName: 'transcribe'
      });
      let session;
      try {
        session = await startSession(voiceChannel, interaction.user, callbacks, 'transcribe');
      } catch (err) {
        console.error('[transcribe] startSession failed:', err.message);
        return interaction.editReply({
          content:
            `${NO} Could not join the voice channel.\n` +
            `\`\`\`${String(err.message).slice(0, 400)}\`\`\`\n` +
            `**Fix:** Node **≥ 22.12**, install \`@discordjs/voice@^0.19\` + \`@snazzah/davey\`, and allow outbound UDP.`
        });
      }

      // Enforce a finite plan allowance; currently transcription access is unlimited.
      const capTimer = Number.isFinite(usage.remainingMinutes) ? setTimeout(async () => {
        const active = getSession(guildId);
        if (!active) return;

        const stopped = stopSession(guildId);
        const result = await finalizeAndPost({ session: stopped, guild, transcriptChannel });

        liveChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xED4245)
              .setDescription(
                `${OUT} Stopped — this server's monthly VC transcription limit (**${usage.limitMinutes} min**) was reached.\n` +
                (result.posted
                  ? `Full transcript posted in ${transcriptChannel}.${result.analysisFailed ? ' AI notes could not be generated.' : ''}\n`
                  : result.reason === 'transcription-failed'
                    ? `Audio transcription failed, so no transcript was posted.\n`
                    : `No speech was captured, so no transcript was posted.\n`) +
                `Upgrade with \`/subscribemenu\` for more.`
              )
          ]
        }).catch(() => {});
      }, usage.remainingMinutes * 60 * 1000) : null;
      if (capTimer) {
        capTimer.unref();
        session.capTimer = capTimer;
      }

      await liveChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0x57F287)
            .setTitle(`${MIC} Transcription Started`)
            .setDescription(
              `${IN} Joined **${voiceChannel.name}** and started listening.\n\n` +
              `• Live transcript updates as people speak\n` +
              `• Speakers are detected automatically\n` +
              `• Reminder after 4 min silence · leave after 5 min\n` +
              `• Plan limit remaining: **${Number.isFinite(usage.remainingMinutes) ? `${usage.remainingMinutes} min` : 'unlimited'}**\n` +
              `• Use \`/transcribe stop\` for the full sermon summary`
            )
        ]
      }).catch(() => {});

      return closeSilently(interaction);
    }

    // ---------- STOP ----------
    if (sub === 'stop') {
      const session = getSession(interaction.guild.id);
      if (!session || session.type !== 'transcribe') {
        const activeCommand = session
          ? session.type === 'aivoice' ? '`/aivoice stop`' : '`/radio stop`'
          : null;
        return interaction.reply({
          content: activeCommand
            ? `${NO} A different voice session is active in this server; use ${activeCommand}.`
            : `${NO} No active transcription in this server.`,
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const stopped = stopSession(interaction.guild.id);

      const settings = await TranscriptSettings.findOne({ guildId: interaction.guild.id });
      const transcriptChannel = settings
        ? await interaction.guild.channels.fetch(settings.transcriptChannelId).catch(() => null)
        : null;

      const result = await finalizeAndPost({ session: stopped, guild: interaction.guild, transcriptChannel });

      let resultText;
      if (result.posted) {
        resultText = `✅ Full sermon transcript posted in ${transcriptChannel}.${result.analysisFailed ? ' AI notes could not be generated.' : ''}`;
      } else if (result.reason === 'no-channel') {
        resultText = `${NO} Transcript channel no longer exists. Ask an admin to run \`/transcribe setup\` again.`;
      } else if (result.reason === 'transcription-failed') {
        resultText = `${NO} Transcription failed. Check the error logs.`;
      } else {
        resultText = '⚠️ No speech was detected during the session.';
      }

      const embed = new EmbedBuilder()
        .setColor(result.posted ? 0x5865F2 : 0xFEE75C)
        .setDescription(`${OUT} ${resultText}`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    // ---------- STATUS ----------
    if (sub === 'status') {
      await interaction.deferReply({ ephemeral: true });
      const session = getSession(interaction.guild.id);

      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle(`${MIC} Transcription Status`);

      if (!session || session.type !== 'transcribe') {
        const usage = await getUsage(interaction.guild.id);
        embed.setDescription(
          `No active transcription session.\n📊 Usage this period: **` +
          `${Number.isFinite(usage.limitMinutes) ? `${usage.usedMinutes}/${usage.limitMinutes} min` : 'unlimited'}**`
        );
      } else {
        const minutes = Math.round((Date.now() - session.startedAt) / 60000);
        const speakerIds = [...session.recognizedSpeakers];
        const speakerNames = await Promise.all(speakerIds.map(id => resolveDisplayName(interaction.guild, id)));

        embed.setDescription(
          `Recording in <#${session.connection.joinConfig.channelId}> for ${minutes} minute(s).${
            speakerNames.length ? `\nRecognized so far: **${speakerNames.join(', ')}**` : '\nNo one has spoken yet.'
          }\nLive lines posted: **${session.liveLines ? session.liveLines.length : 0}**`
        );
      }

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
