const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const TranscriptSettings = require('../models/TranscriptSettings');
const RadioArchive = require('../models/RadioArchive');
const {
  startSession,
  stopSession,
  getSession,
  cleanupSession,
  waitForSessionChunks
} = require('../utils/voiceSession');
const { getUsage } = require('../utils/transcribeUsage');
const { buildPricingRow } = require('../utils/pricingEmbed');
const { isFfmpegAvailable } = require('../utils/ffmpegCheck');
const { closeSilently } = require('../utils/interactionHelpers');
const { createTranscriptionCallbacks, finalizeAndPost, resolveDisplayName } = require('../utils/voiceTranscription');
const { startRadioPresence, stopRadioPresence } = require('../utils/radioPresence');
const {
  buildRadioConsentComponents,
  buildArchiveApprovalComponents,
  initializeRadioConsents
} = require('../utils/radioConsent');
const { startRadioMedia } = require('../utils/radioMedia');
const { NO, MIC, IN, OUT } = require('../utils/emojis');

function describeFinalResult(result, transcriptChannel) {
  let description;
  if (result.posted) {
    description = result.analysisFailed
      ? `Radio transcript posted in ${transcriptChannel}, but AI study notes could not be generated.`
      : `Radio transcript and study notes posted in ${transcriptChannel}.`;
  } else if (result.reason === 'transcription-failed') {
    description = 'Transcription failed, so no Radio notes were posted. Check the bot logs.';
  } else if (result.reason === 'analysis-failed') {
    description = 'The transcript was captured, but AI study notes could not be generated.';
  } else if (result.reason === 'post-failed') {
    description = 'The session was processed, but Discord could not accept the Radio notes post.';
  } else if (result.reason === 'no-channel') {
    description = 'The notes channel is unavailable. Set a valid channel with `/transcribe setup`.';
  } else {
    description = 'No speech was detected during the Radio session.';
  }
  if (result.recordingPending) {
    description += ' A private recording is ready; a server manager can request speaker approval with `/radio publish`.';
  }
  if (result.recordingFailed) {
    description += ' The private recording could not be finalized; check the bot logs.';
  }
  return description;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('radio')
    .setDescription('Radio is in beta testing and is not currently available')
    .addSubcommand(sub =>
      sub.setName('start')
        .setDescription('Start a session and create a transcript and study notes')
        .addBooleanOption(option =>
          option.setName('participants_informed')
            .setDescription('Confirm everyone knows their audio will be transcribed and analyzed')
            .setRequired(true)
        )
        .addStringOption(option =>
          option.setName('topic')
            .setDescription('Optional topic for this session')
            .setMaxLength(100)
            .setRequired(false)
        )
        .addUserOption(option =>
          option.setName('preacher')
            .setDescription('Who is leading this session? Defaults to you.')
            .setRequired(false)
        )
        .addBooleanOption(option =>
          option.setName('recording')
            .setDescription('Let participants separately opt in to a private audio recording')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('stop')
        .setDescription('End the Radio session and post its transcript and study notes')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show the current Radio session status')
    )
    .addSubcommand(sub =>
      sub.setName('publish')
        .setDescription('Ask recorded speakers for permission before publishing the latest recording')
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;
    const guildId = guild.id;

    if (sub === 'start') {
      if (!interaction.options.getBoolean('participants_informed')) {
        return interaction.reply({
          content: `${NO} Please tell everyone in the voice channel that the session will be transcribed and analyzed before starting Radio.`,
          ephemeral: true
        });
      }

      if (!isFfmpegAvailable()) {
        return interaction.reply({
          content:
            `${NO} Radio transcription is unavailable because FFmpeg is not installed correctly on the host. ` +
            `Install the project dependencies on the host, then try again.`,
          ephemeral: true
        });
      }

      const voiceChannel = interaction.member.voice.channel;
      if (!voiceChannel) {
        return interaction.reply({
          content: `${NO} Join the voice channel where you want to host Radio first.`,
          ephemeral: true
        });
      }

      const selectedPreacher = interaction.options.getUser('preacher');
      let preacherMember = interaction.member;
      if (selectedPreacher && selectedPreacher.id !== interaction.user.id) {
        preacherMember = guild.members.cache.get(selectedPreacher.id);
        if (!preacherMember) {
          try {
            preacherMember = await guild.members.fetch(selectedPreacher.id);
          } catch (err) {
            console.error('[radio] Could not verify selected preacher:', err);
            return interaction.reply({
              content: `${NO} I couldn't verify that preacher's server membership. Please try again.`,
              ephemeral: true
            });
          }
        }
      }
      if (preacherMember.voice.channelId !== voiceChannel.id) {
        return interaction.reply({
          content: `${NO} The selected preacher must be in your Radio voice channel.`,
          ephemeral: true
        });
      }
      const preacherName = preacherMember.displayName;
      const preacherAvatarUrl = preacherMember.displayAvatarURL({ extension: 'png', size: 128 });

      const activeSession = getSession(guildId);
      if (activeSession) {
        const activeCommand = activeSession.type === 'aivoice'
          ? '`/aivoice stop`'
          : activeSession.type === 'radio'
            ? '`/radio stop`'
            : '`/transcribe stop`';
        return interaction.reply({
          content: `⚠️ A voice session is already running in this server. End it with ${activeCommand} before starting Radio.`,
          ephemeral: true
        });
      }

      let settings = await TranscriptSettings.findOne({ guildId });
      let transcriptChannel = settings
        ? await guild.channels.fetch(settings.transcriptChannelId).catch(() => null)
        : null;
      if (transcriptChannel && !transcriptChannel.isTextBased()) transcriptChannel = null;

      if (!transcriptChannel) {
        transcriptChannel = interaction.channel;
        if (!settings) {
          settings = await TranscriptSettings.findOneAndUpdate(
            { guildId },
            { $setOnInsert: { guildId, transcriptChannelId: transcriptChannel.id } },
            { upsert: true, new: true }
          );
        }
      }

      const usage = await getUsage(guildId);
      if (usage.remainingMinutes <= 0) {
        return interaction.reply({
          content:
            `${NO} This server has used all **${usage.limitMinutes} min** of VC transcription for this period. ` +
            `Upgrade to host more Radio sessions.`,
          components: [buildPricingRow()],
          ephemeral: true
        });
      }

      const topic = interaction.options.getString('topic')?.trim() || null;
      const recordingEnabled = interaction.options.getBoolean('recording') || false;
      await interaction.deferReply({ ephemeral: true });

      const topicLine = topic ? `\n**Topic:** ${topic}` : '';
      const preacherLine = `\n**Preacher:** ${preacherName}`;
      let noticeMessage;
      try {
        noticeMessage = await transcriptChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xE9AE4B)
              .setTitle('📻 Radio is starting')
              .setDescription(
                `A people-led sermon or Bible study is about to begin. Each participant must separately consent before their audio is transcribed or recorded.` +
                `${recordingEnabled ? '\nA private audio recording will be made only from speakers who opt in. It will not be published without each recorded speaker’s separate approval.' : ''}` +
                `${topicLine}${preacherLine}\n\n` +
                `Participants were confirmed as informed by ${interaction.user}.`
              )
          ]
        });
      } catch (err) {
        console.error('[radio] Could not post recording notice:', err);
        return interaction.editReply({
          content: `${NO} I couldn't post the Radio recording notice in ${transcriptChannel}; no voice recording was started. Check my channel permissions.`
        });
      }

      const callbacks = createTranscriptionCallbacks({
        guild,
        liveChannel: transcriptChannel,
        transcriptChannel,
        settings,
        sessionType: 'radio',
        commandName: 'radio'
      });
      callbacks.initializeSession = session => initializeRadioConsents(session, {
        recordingEnabled
      });

      let session;
      try {
        session = await startSession(voiceChannel, interaction.user, callbacks, 'radio');
      } catch (err) {
        console.error('[radio] startSession failed:', err.message);
        await noticeMessage.edit({
          embeds: [
            new EmbedBuilder()
              .setColor(0xED4245)
              .setTitle('📻 Radio did not start')
              .setDescription('The bot could not connect to voice, so no session was recorded.')
          ]
        }).catch(editError => console.error('[radio] Could not update failed-start notice:', editError));
        return interaction.editReply({
          content:
            `${NO} Could not join the voice channel.\n` +
            `\`\`\`${String(err.message).slice(0, 400)}\`\`\`\n` +
            `Check the host's Discord voice dependencies and outbound UDP access.`
        });
      }

      session.topic = topic;
      session.outputChannel = transcriptChannel;
      try {
        await startRadioPresence(session, guild, voiceChannel, topic, interaction.user.id, {
          recordingEnabled,
          preacherName,
          preacherAvatarUrl
        });
        await startRadioMedia(session);
      } catch (err) {
        console.error('[radio] Could not initialize Radio status or media:', err);
        const stopped = stopSession(guildId);
        await waitForSessionChunks(stopped);
        await stopRadioPresence(stopped).catch(cleanupError => {
          console.error('[radio] Could not clear failed start status:', cleanupError);
        });
        cleanupSession(stopped);
        await noticeMessage.edit({
          embeds: [
            new EmbedBuilder()
              .setColor(0xED4245)
              .setTitle('📻 Radio did not start')
              .setDescription('Radio could not initialize its recording services, so audio capture was stopped.')
          ]
        }).catch(editError => console.error('[radio] Could not update failed-start notice:', editError));
        return interaction.editReply({
          content: `${NO} Radio could not initialize its status or recording service, so the session was stopped. Check the bot logs.`
        });
      }

      session.consentPromptedUserIds = new Set();
      session.onConsentRequest = async userId => {
        if (session.consentPromptedUserIds.has(userId)) return;
        session.consentPromptedUserIds.add(userId);
        await transcriptChannel.send({
          content: `<@${userId}> Please review the Radio consent panel before speaking. Audio is not captured until you opt in.`,
          components: buildRadioConsentComponents(session)
        });
      };

      const capTimer = Number.isFinite(usage.remainingMinutes) ? setTimeout(async () => {
        const active = getSession(guildId);
        if (active !== session) return;

        const stopped = stopSession(guildId);
        const result = await finalizeAndPost({ session: stopped, guild, transcriptChannel });
        transcriptChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xED4245)
              .setDescription(
                `${OUT} Radio stopped because the server reached its monthly VC transcription limit ` +
                `(**${usage.limitMinutes} min**). ${describeFinalResult(result, transcriptChannel)}`
              )
          ]
        }).catch(err => console.error('[radio] Could not post usage-limit notice:', err));
      }, usage.remainingMinutes * 60 * 1000) : null;
      if (capTimer) {
        capTimer.unref();
        session.capTimer = capTimer;
      }

      await noticeMessage.edit({
        embeds: [
          new EmbedBuilder()
            .setColor(0x1687B6)
            .setTitle('📻 Radio is live')
            .setDescription(
              `${IN} Joined **${voiceChannel.name}** for a people-led sermon or Bible study.` +
              `${topicLine}${preacherLine}\n\n` +
              `Audio capture is off until each participant chooses their permissions in the consent panel below. Transcription and private recording are separate choices.\n` +
              `The transcript and AI-generated study notes will be posted here when the session ends.\n` +
              `${recordingEnabled ? `If every recorded speaker approves publication, the recording will be available at ${process.env.WEBSITE_URL || 'http://localhost:3000'}/radio.html.\n` : ''}` +
              `Participants were confirmed as informed by ${interaction.user}.\n\n` +
              `Use \`/radio stop\` to finish · **${Number.isFinite(usage.remainingMinutes) ? `${usage.remainingMinutes} VC minutes` : 'unlimited VC minutes'}** remain.`
            )
        ],
        components: buildRadioConsentComponents(session)
      }).catch(err => console.error('[radio] Could not update live notice:', err));

      return closeSilently(interaction);
    }

    if (sub === 'stop') {
      const session = getSession(guildId);
      if (!session || session.type !== 'radio') {
        const activeCommand = session
          ? session.type === 'aivoice' ? '`/aivoice stop`' : '`/transcribe stop`'
          : null;
        return interaction.reply({
          content: activeCommand
            ? `${NO} Radio is not active; this server has a different voice session. Use ${activeCommand}.`
            : `${NO} There is no active Radio session in this server.`,
          ephemeral: true
        });
      }

      if (
        session.startedBy !== interaction.user.id &&
        !interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)
      ) {
        return interaction.reply({
          content: `${NO} Only the Radio host or a server manager can stop this session.`,
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });
      const stopped = stopSession(guildId);
      let transcriptChannel = session.outputChannel;
      if (!transcriptChannel) {
        const settings = await TranscriptSettings.findOne({ guildId });
        transcriptChannel = settings
          ? await guild.channels.fetch(settings.transcriptChannelId).catch(() => null)
          : null;
      }
      const result = await finalizeAndPost({ session: stopped, guild, transcriptChannel });

      await interaction.channel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(result.posted ? 0x1687B6 : 0xFEE75C)
            .setDescription(
              `${OUT} ${describeFinalResult(result, transcriptChannel)}`
            )
        ]
      });
      return closeSilently(interaction);
    }

    if (sub === 'publish') {
      await interaction.deferReply({ ephemeral: true });
      const archive = await RadioArchive.findOne({
        guildId,
        status: 'pending-publish'
      }).sort({ createdAt: -1 });
      if (!archive) {
        return interaction.editReply({
          content: `${NO} There is no private Radio recording waiting to be published.`
        });
      }
      if (
        archive.startedBy !== interaction.user.id &&
        !interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)
      ) {
        return interaction.editReply({
          content: `${NO} Only the Radio host or a server manager can request recording approval.`
        });
      }

      archive.status = 'awaiting-approval';
      archive.approvalRequestedAt = new Date();
      await archive.save();
      const speakers = archive.speakerIds.map(id => `<@${id}>`).join(' ');
      try {
        await interaction.channel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xD7A64E)
              .setTitle('📻 Permission requested to publish a Radio recording')
              .setDescription(
                `${speakers}\n\nThe recording stays private unless every recorded speaker approves. Anyone may decline; declining deletes the recording.`
              )
          ],
          components: buildArchiveApprovalComponents(archive.publicId)
        });
      } catch (err) {
        archive.status = 'pending-publish';
        archive.approvalRequestedAt = null;
        await archive.save();
        throw err;
      }
      return interaction.editReply({
        content: 'Approval requests were sent to everyone recorded. The archive will appear on the public Radio page only after every speaker approves.'
      });
    }

    if (sub === 'status') {
      await interaction.deferReply({ ephemeral: true });
      const session = getSession(guildId);
      const embed = new EmbedBuilder()
        .setColor(0x1687B6)
        .setTitle('📻 Radio status');

      if (!session || session.type !== 'radio') {
        embed.setDescription(session
          ? 'Radio is not active; another voice session is running in this server.'
          : 'No Radio session is active right now.');
      } else {
        const minutes = Math.round((Date.now() - session.startedAt) / 60000);
        const speakerNames = await Promise.all(
          [...session.recognizedSpeakers].map(id => resolveDisplayName(guild, id))
        );
        embed.setDescription(
          `Live in <#${session.connection.joinConfig.channelId}> for **${minutes} minute(s)**.` +
          (session.topic ? `\n**Topic:** ${session.topic}` : '') +
          `\n**Transcription / AI notes:** ${session.transcriptionConsentIds.size} participant(s) opted in` +
          `\n**Recording:** ${session.recordingConsentIds.size} participant(s) opted in` +
          (speakerNames.length
            ? `\n**Speakers:** ${speakerNames.join(', ')}`
            : '\nNo one has spoken yet.') +
          `\nLive transcript updates: **${session.liveLines.length}**`
        );
      }

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
