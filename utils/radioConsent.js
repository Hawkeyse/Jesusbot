const fs = require('fs/promises');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const RadioArchive = require('../models/RadioArchive');
const { getSession } = require('./voiceSession');

function buildRadioConsentComponents(session) {
  const buttons = [
    new ButtonBuilder()
      .setCustomId(`radio-consent:transcription:${session.guildId}`)
      .setLabel('Allow transcription & AI notes')
      .setStyle(ButtonStyle.Primary)
  ];

  if (session.recordingEnabled) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`radio-consent:recording:${session.guildId}`)
        .setLabel('Allow session recording')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  buttons.push(
    new ButtonBuilder()
      .setCustomId(`radio-consent:withdraw:${session.guildId}`)
      .setLabel('Withdraw my consent')
      .setStyle(ButtonStyle.Danger)
  );

  return [new ActionRowBuilder().addComponents(buttons)];
}

function initializeRadioConsents(session, { recordingEnabled }) {
  session.requiresConsent = true;
  session.recordingEnabled = recordingEnabled;
  session.transcriptionConsentIds = new Set();
  session.recordingConsentIds = new Set();
  session.canCaptureAudio = userId =>
    session.transcriptionConsentIds.has(userId) ||
    session.recordingConsentIds.has(userId);
  session.setRadioConsent = (userId, purpose, enabled) => {
    const set = {
      transcription: session.transcriptionConsentIds,
      recording: session.recordingConsentIds
    }[purpose];
    if (!set) throw new Error(`Unknown Radio consent purpose: ${purpose}`);

    if (enabled) set.add(userId);
    else set.delete(userId);

    if (purpose === 'recording') session.media?.recordingMixer?.setSpeakerEnabled(userId, enabled);
    if (purpose === 'transcription' && !enabled) session.stopTranscriptionCapture?.(userId);
    if (!session.canCaptureAudio(userId)) session.stopSpeakerCapture?.(userId);
  };
}

async function handleRadioConsent(interaction, [, purpose, guildId]) {
  const session = getSession(guildId);
  if (!interaction.guild || !session || session.type !== 'radio' || interaction.guildId !== guildId) {
    return interaction.reply({ content: 'This Radio session is no longer active.', ephemeral: true });
  }
  let member = interaction.guild.members.cache.get(interaction.user.id);
  if (!member) {
    try {
      member = await interaction.guild.members.fetch(interaction.user.id);
    } catch (err) {
      console.error('[radio] Could not verify consent participant voice status:', err);
      return interaction.reply({
        content: 'I could not verify your voice channel. Please try again in a moment.',
        ephemeral: true
      });
    }
  }
  if (interaction.user.bot || member?.voice.channelId !== session.connection.joinConfig.channelId) {
    return interaction.reply({
      content: 'Join this Radio voice channel before changing your audio consent.',
      ephemeral: true
    });
  }

  if (purpose === 'withdraw') {
    for (const consent of ['transcription', 'recording']) {
      session.setRadioConsent(interaction.user.id, consent, false);
    }
    return interaction.reply({
      content: 'Your Radio audio capture has stopped. Audio already transcribed cannot be recalled.',
      ephemeral: true
    });
  }

  if (purpose === 'recording' && !session.recordingEnabled) {
    return interaction.reply({ content: 'That audio use was not enabled for this session.', ephemeral: true });
  }

  session.setRadioConsent(interaction.user.id, purpose, true);
  const label = {
    transcription: 'transcription and AI-generated study notes',
    recording: 'a private session recording that is not published unless every recorded speaker separately approves it'
  }[purpose];
  return interaction.reply({
    content: `You consented to ${label}. You can withdraw during the session using the consent panel.`,
    ephemeral: true
  });
}

async function handleArchiveConsent(interaction, [, decision, publicId]) {
  if (!interaction.guildId) {
    return interaction.reply({ content: 'Recording approval must be given in the server.', ephemeral: true });
  }

  const archive = await RadioArchive.findOne({
    publicId,
    guildId: interaction.guildId,
    status: 'awaiting-approval'
  });
  if (!archive || !archive.speakerIds.includes(interaction.user.id)) {
    return interaction.reply({
      content: 'This recording approval is unavailable or you were not recorded in this session.',
      ephemeral: true
    });
  }

  if (decision === 'decline') {
    const rejected = await RadioArchive.findOneAndUpdate(
      { _id: archive._id, status: 'awaiting-approval' },
      { $set: { status: 'rejected' } },
      { new: true }
    );
    if (!rejected) {
      return interaction.reply({ content: 'This recording approval has already closed.', ephemeral: true });
    }
    try {
      await fs.unlink(archive.filePath);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.error('[radio] Could not delete declined recording:', err);
        return interaction.reply({
          content: 'The recording is marked not for publication, but its private audio file could not be deleted. Please notify a server manager.',
          ephemeral: true
        });
      }
    }
    return interaction.reply({
      content: 'The recording will not be published. Its audio file has been removed.',
      ephemeral: true
    });
  }

  if (decision !== 'approve') {
    return interaction.reply({ content: 'Unknown recording approval action.', ephemeral: true });
  }

  await RadioArchive.updateOne(
    { _id: archive._id, status: 'awaiting-approval' },
    { $addToSet: { approvedSpeakerIds: interaction.user.id } }
  );
  const updated = await RadioArchive.findById(archive._id);
  if (!updated || updated.status !== 'awaiting-approval') {
    return interaction.reply({ content: 'This recording approval has already closed.', ephemeral: true });
  }
  const allApproved = updated.speakerIds.every(id => updated.approvedSpeakerIds.includes(id));
  if (allApproved) {
    await RadioArchive.updateOne(
      {
        _id: updated._id,
        status: 'awaiting-approval',
        approvedSpeakerIds: { $all: updated.speakerIds }
      },
      { $set: { status: 'published', publishedAt: new Date() } }
    );
  }

  const published = allApproved && await RadioArchive.exists({
    _id: updated._id,
    status: 'published'
  });
  return interaction.reply({
    content: published
      ? 'Everyone recorded has approved. The recording is now public on the Radio page.'
      : 'Your approval is saved. The recording stays private until every recorded speaker approves.',
    ephemeral: true
  });
}

async function handleRadioComponent(interaction) {
  if (!interaction.isButton()) return false;
  const parts = interaction.customId.split(':');
  if (parts[0] === 'radio-consent' && parts.length === 3) {
    await handleRadioConsent(interaction, parts);
    return true;
  }
  if (parts[0] === 'radio-archive' && parts.length === 3) {
    await handleArchiveConsent(interaction, parts);
    return true;
  }
  return false;
}

function buildArchiveApprovalComponents(publicId) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`radio-archive:approve:${publicId}`)
        .setLabel('Approve public publishing')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`radio-archive:decline:${publicId}`)
        .setLabel('Do not publish')
        .setStyle(ButtonStyle.Danger)
    )
  ];
}

module.exports = {
  buildRadioConsentComponents,
  buildArchiveApprovalComponents,
  initializeRadioConsents,
  handleRadioComponent
};
