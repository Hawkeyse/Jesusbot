const { randomUUID } = require('crypto');
const fs = require('fs/promises');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const RadioArchive = require('../models/RadioArchive');
const { transcribeSession, analyzeSermon } = require('./aiProcess');
const { generateSermonCard } = require('./sermonCard');
const { getSession, stopSession, cleanupSession } = require('./voiceSession');
const { addUsage } = require('./transcribeUsage');
const { stopRadioPresence } = require('./radioPresence');
const { stopRadioMedia } = require('./radioMedia');
const { MIC, OUT } = require('./emojis');

async function resolveDisplayName(guild, userId) {
  let member = guild.members.cache.get(userId);
  if (!member) member = await guild.members.fetch(userId).catch(() => null);
  return member ? member.displayName : 'Unknown Speaker';
}

function getPreacherName(transcript) {
  const wordCounts = new Map();
  for (const paragraph of transcript.split(/\n\s*\n/)) {
    const match = paragraph.match(/^([^:\n]+):\s*([\s\S]*)$/);
    if (!match) continue;

    const name = match[1].trim();
    const wordCount = (match[2].match(/\S+/g) || []).length;
    if (name && wordCount) wordCounts.set(name, (wordCounts.get(name) || 0) + wordCount);
  }

  let preacherName = 'Unknown Speaker';
  let maxWords = 0;
  for (const [name, wordCount] of wordCounts) {
    if (wordCount > maxWords) {
      preacherName = name;
      maxWords = wordCount;
    }
  }
  return preacherName;
}

async function finalizeAndPost({ session, guild, transcriptChannel }) {
  const durationMinutes = Math.max(1, Math.round((Date.now() - session.startedAt) / 60000));
  let recordingPending = false;
  let recordingFailed = false;
  let recordingFilePath = null;
  if (session.type === 'radio') {
    try {
      await stopRadioPresence(session);
    } catch (err) {
      console.error('[voice transcription] Could not clear Radio dashboard status:', err);
    }
    recordingFilePath = session.media?.recordingPath || null;
    try {
      const recording = await stopRadioMedia(session);
      if (recording && recording.recordingPath) {
        recordingFilePath = recording.recordingPath;
        const stats = await fs.stat(recordingFilePath);
        if (stats.size > 1024) {
          await RadioArchive.create({
            publicId: randomUUID(),
            guildId: guild.id,
            guildName: guild.name,
            guildIconUrl: session.guildIconUrl,
            preacherName: session.preacherName || 'Session host',
            preacherAvatarUrl: session.preacherAvatarUrl || null,
            startedBy: session.startedBy,
            topic: session.topic,
            startedAt: new Date(session.startedAt),
            durationMinutes,
            filePath: recordingFilePath,
            speakerIds: recording.recordedSpeakerIds,
            status: 'pending-publish'
          });
          recordingPending = true;
        } else {
          await fs.unlink(recordingFilePath).catch(err => {
            if (err.code !== 'ENOENT') console.error('[voice transcription] Could not remove empty Radio recording:', err);
          });
          recordingFilePath = null;
        }
      } else if (recordingFilePath) {
        try {
          await fs.unlink(recordingFilePath);
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
        }
        recordingFilePath = null;
      }
    } catch (err) {
      recordingFailed = true;
      console.error('[voice transcription] Could not finalize Radio recording:', err);
      if (recordingFilePath) {
        await fs.unlink(recordingFilePath).catch(deleteError => {
          if (deleteError.code !== 'ENOENT') console.error('[voice transcription] Could not remove incomplete Radio recording:', deleteError);
        });
      }
    }
  }
  await addUsage(guild.id, durationMinutes).catch(err => {
    console.error('[voice transcription] Usage billing failed:', err);
  });

  let fullTranscript = '';
  try {
    fullTranscript = await transcribeSession(session, guild);
  } catch (err) {
    console.error('[voice transcription] Transcription failed:', err);
    cleanupSession(session);
    return { posted: false, durationMinutes, reason: 'transcription-failed', recordingPending, recordingFailed };
  }

  if (!fullTranscript || !fullTranscript.trim()) {
    cleanupSession(session);
    return {
      posted: false,
      durationMinutes,
      reason: session.transcriptionFailures ? 'transcription-failed' : 'no-speech',
      recordingPending,
      recordingFailed
    };
  }

  if (!transcriptChannel) {
    cleanupSession(session);
    return { posted: false, durationMinutes, reason: 'no-channel', recordingPending, recordingFailed };
  }

  const isRadio = session.type === 'radio';
  let analysis;
  let analysisFailed = false;
  try {
    analysis = await analyzeSermon(fullTranscript, {
      mode: isRadio ? 'radio' : 'sermon',
      topic: session.topic
    });
  } catch (err) {
    console.error('[voice transcription] Session analysis failed:', err);
    analysisFailed = true;
    analysis = {
      title: isRadio ? 'Radio Session' : 'Sermon Transcript',
      bibleReferences: [],
      recommendedBibleVerse: null,
      summary: '',
      keyPoints: []
    };
  }

  const preacherName = getPreacherName(fullTranscript);
  const speakerIds = [...session.recognizedSpeakers];
  const speakerNames = await Promise.all(speakerIds.map(id => resolveDisplayName(guild, id)));
  const speakerField = speakerNames.length ? speakerNames.join(', ') : 'Unknown';

  const embed = new EmbedBuilder()
    .setColor(isRadio ? 0x1687B6 : 0x5865F2)
    .setDescription(isRadio ? '📻 **Radio Session Notes**' : `${MIC} **Sermon Transcript**`)
    .addFields(
      { name: '📌 Title', value: analysis.title || (isRadio ? 'Radio Session' : 'Untitled Sermon') },
      {
        name: `${MIC} Speaker${speakerNames.length === 1 ? '' : 's'}`,
        value: speakerField,
        inline: true
      },
      {
        name: '📖 Recommended Bible Verse',
        value: analysis.recommendedBibleVerse || 'No clear recommendation from the session',
        inline: true
      },
      {
        name: '📝 Transcript',
        value: fullTranscript.length > 1000 ? fullTranscript.slice(0, 1000) + '...' : fullTranscript
      }
    );

  if (isRadio && session.topic) {
    embed.addFields({ name: '📚 Session topic', value: session.topic });
  }
  if (analysis.bibleReferences.length) {
    embed.addFields({ name: '📖 Bible References', value: analysis.bibleReferences.join('\n') });
  }
  if (analysis.summary) {
    embed.addFields({ name: '📝 Summary', value: analysis.summary });
  }
  if (analysis.keyPoints.length) {
    embed.addFields({ name: '💡 Key Points', value: analysis.keyPoints.map(point => `• ${point}`).join('\n') });
  }
  if (session.transcriptionFailures) {
    embed.addFields({
      name: '⚠️ Transcription notice',
      value: `${session.transcriptionFailures} audio segment(s) could not be recovered after retry.`
    });
  }
  if (analysisFailed) {
    embed.addFields({
      name: '⚠️ AI notes unavailable',
      value: 'The transcript is attached, but AI-generated study notes could not be created.'
    });
  }
  if (recordingPending) {
    embed.addFields({
      name: '🔒 Private Radio recording',
      value: 'A private audio recording is ready. A server manager can run `/radio publish` to request approval from every recorded speaker.'
    });
  } else if (recordingFailed) {
    embed.addFields({
      name: '⚠️ Radio recording unavailable',
      value: 'The recording could not be finalized, so it was not made public. Check the bot logs.'
    });
  }

  embed.addFields({
    name: '​',
    value: `⏱️ Duration: ${durationMinutes} minute(s)\n📅 ${new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })}\n🤖 Transcribed by Jesus`
  });

  const transcriptName = isRadio ? 'radio-session-transcript.txt' : 'full-transcript.txt';
  const attachment = new AttachmentBuilder(Buffer.from(fullTranscript, 'utf-8'), { name: transcriptName });
  const files = [attachment];
  if (analysis.summary && analysis.keyPoints.length) {
    try {
      const card = await generateSermonCard({
        title: analysis.title,
        summary: analysis.summary,
        recommendedBibleVerse: analysis.recommendedBibleVerse,
        keyPoints: analysis.keyPoints
      }, {
        preacherName,
        serverLogoUrl: guild.iconURL({ extension: 'png', size: 256 })
      }, {
        sessionType: isRadio ? 'radio' : 'sermon'
      });
      files.push(new AttachmentBuilder(card, {
        name: isRadio ? 'radio-study-notes.png' : 'sermon-notes.png'
      }));
    } catch (err) {
      console.error('[voice transcription] Notes card generation failed:', err);
    }
  } else {
    console.error('[voice transcription] Notes card skipped: analysis did not provide a summary and key points');
  }

  try {
    await transcriptChannel.send({ embeds: [embed], files });
    return { posted: true, durationMinutes, analysisFailed, recordingPending, recordingFailed };
  } catch (err) {
    console.error('[voice transcription] Could not post session notes:', err);
    return { posted: false, durationMinutes, reason: 'post-failed', recordingPending, recordingFailed };
  } finally {
    cleanupSession(session);
  }
}

function resultDescription(result, transcriptChannel, mode, action) {
  const contentType = mode === 'radio' ? 'Radio transcript' : 'Full transcript';
  let description;
  if (result.posted) {
    description = result.analysisFailed
      ? `${contentType} ${action} in ${transcriptChannel}, but AI notes could not be generated.`
      : `${mode === 'radio' ? 'Radio notes' : contentType} ${action} in ${transcriptChannel}.`;
  } else if (result.reason === 'transcription-failed') {
    description = 'Audio transcription failed, so no notes were posted.';
  } else if (result.reason === 'analysis-failed') {
    description = 'The transcript was captured, but its study notes could not be generated.';
  } else if (result.reason === 'no-channel') {
    description = 'Notes could not be posted because the configured text channel is unavailable.';
  } else if (result.reason === 'post-failed') {
    description = 'The session was processed, but Discord could not accept the notes post.';
  } else {
    description = 'No speech was captured, so no notes were posted.';
  }
  if (result.recordingPending) description += ' A private recording is ready for speaker approval; the host can use `/radio publish`.';
  if (result.recordingFailed) description += ' The private recording could not be finalized; check the bot logs.';
  return description;
}

function createTranscriptionCallbacks({
  guild,
  liveChannel,
  transcriptChannel,
  settings,
  sessionType = 'transcribe',
  commandName = 'transcribe'
}) {
  let liveMessage = null;
  let liveBuffer = '';
  let lastSpeakerId = null;
  const isRadio = sessionType === 'radio';

  return {
    onNewSpeaker: async userId => {
      if (settings && !settings.announceSpeakers) return;
      const name = await resolveDisplayName(guild, userId);
      liveChannel.send(`${MIC} Recognized speaker: **${name}**`).catch(() => {});
    },

    onLiveTranscript: async (userId, text) => {
      const name = await resolveDisplayName(guild, userId);
      const speakerChanged = userId !== lastSpeakerId;
      const headered = `**${name}:** ${text}`;
      const addition = speakerChanged ? headered : text;
      const separator = speakerChanged ? '\n\n' : ' ';
      let nextBuffer = liveBuffer ? `${liveBuffer}${separator}${addition}` : addition;

      if (liveBuffer && nextBuffer.length > 1800) {
        liveMessage = null;
        nextBuffer = headered;
      }

      liveBuffer = nextBuffer;
      lastSpeakerId = userId;
      const embed = new EmbedBuilder()
        .setColor(isRadio ? 0x1687B6 : 0x5865F2)
        .setTitle(isRadio ? '📻 Live Radio Transcript' : `${MIC} Live Transcript`)
        .setDescription(liveBuffer);

      try {
        if (!liveMessage) {
          liveMessage = await liveChannel.send({ embeds: [embed] });
        } else {
          await liveMessage.edit({ embeds: [embed] });
        }
      } catch (err) {
        console.error('[voice transcription] Live transcript update failed:', err.message);
        liveMessage = await liveChannel.send({ embeds: [embed] }).catch(() => null);
      }
    },

    onSilenceRemind: () => {
      liveChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xFEE75C)
            .setDescription(`⏳ No one has spoken for **4 minutes**. Still listening — use \`/${commandName} stop\` to finish.`)
        ]
      }).catch(() => {});
    },

    onSilenceLeave: async () => {
      const active = getSession(guild.id);
      if (!active || active.type !== sessionType) return;

      const stopped = stopSession(guild.id);
      const result = await finalizeAndPost({ session: stopped, guild, transcriptChannel });
      const resultText = resultDescription(result, transcriptChannel, sessionType, 'posted');

      liveChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xED4245)
            .setDescription(`${OUT} Left the voice channel after **5 minutes** of silence.\n${resultText}`)
        ]
      }).catch(() => {});
    },

    onDisconnect: async stoppedSession => {
      const result = await finalizeAndPost({ session: stoppedSession, guild, transcriptChannel });
      liveChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(result.posted ? (isRadio ? 0x1687B6 : 0x5865F2) : 0xED4245)
            .setDescription(`${OUT} Voice connection was lost.\n${resultDescription(result, transcriptChannel, sessionType, 'saved')}`)
        ]
      }).catch(() => {});
    }
  };
}

module.exports = {
  createTranscriptionCallbacks,
  finalizeAndPost,
  resolveDisplayName
};
