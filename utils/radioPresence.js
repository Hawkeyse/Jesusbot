const { randomUUID } = require('crypto');
const RadioSession = require('../models/RadioSession');

const PRESENCE_TTL_MS = 60_000;
const HEARTBEAT_INTERVAL_MS = 20_000;

function countHumanParticipants(channel) {
  if (!channel || !channel.members) return 0;
  return channel.members.filter(member => !member.user.bot).size;
}

async function getVoiceChannel(guild, channelId) {
  const cachedChannel = guild.channels.cache.get(channelId);
  if (cachedChannel) return cachedChannel;
  return guild.channels.fetch(channelId).catch(() => null);
}

async function refreshRadioPresence(guild, channelId) {
  const channel = await getVoiceChannel(guild, channelId);
  if (!channel || !channel.isVoiceBased()) return false;

  const now = new Date();
  const result = await RadioSession.updateOne(
    {
      guildId: guild.id,
      voiceChannelId: channelId,
      expiresAt: { $gt: now }
    },
    {
      $set: {
        voiceChannelName: channel.name,
        participantCount: countHumanParticipants(channel),
        expiresAt: new Date(now.getTime() + PRESENCE_TTL_MS)
      }
    }
  );
  return result.matchedCount > 0;
}

async function startRadioPresence(
  session,
  guild,
  voiceChannel,
  topic,
  startedBy,
  {
    recordingEnabled = false,
    preacherName = 'Session host',
    preacherAvatarUrl = null
  } = {}
) {
  const now = new Date();
  const active = await RadioSession.findOne({
    guildId: guild.id,
    expiresAt: { $gt: now }
  });
  if (active) throw new Error('A Radio dashboard session is already active for this server.');

  session.radioStartedAt = new Date(session.startedAt);
  session.recordingEnabled = recordingEnabled;
  session.preacherName = preacherName;
  session.preacherAvatarUrl = preacherAvatarUrl;
  session.guildIconUrl = guild.iconURL({ extension: 'png', size: 128 });
  if (recordingEnabled) session.recordingId = randomUUID();
  const expiresAt = new Date(now.getTime() + PRESENCE_TTL_MS);
  await RadioSession.findOneAndUpdate(
    { guildId: guild.id },
    {
      $set: {
        voiceChannelId: voiceChannel.id,
        voiceChannelName: voiceChannel.name,
        guildName: guild.name,
        guildIconUrl: session.guildIconUrl,
        preacherName,
        preacherAvatarUrl,
        topic,
        startedBy,
        startedAt: session.radioStartedAt,
        recordingEnabled,
        participantCount: countHumanParticipants(voiceChannel),
        expiresAt
      }
    },
    { upsert: true, new: true, runValidators: true }
  );

  const heartbeat = setInterval(() => {
    refreshRadioPresence(guild, voiceChannel.id).catch(err => {
      console.error('[radio] Presence heartbeat failed:', err);
    });
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();
  session.radioPresenceHeartbeat = heartbeat;
}

async function stopRadioPresence(session) {
  if (session && session.radioPresenceHeartbeat) {
    clearInterval(session.radioPresenceHeartbeat);
    session.radioPresenceHeartbeat = null;
  }
  if (!session || session.type !== 'radio' || !session.radioStartedAt) return;

  await RadioSession.deleteOne({
    guildId: session.guildId,
    startedAt: session.radioStartedAt
  });
}

async function updateRadioPresenceFromVoiceState(oldState, newState) {
  const guild = newState.guild || oldState.guild;
  if (!guild) return;

  const session = await RadioSession.findOne({
    guildId: guild.id,
    expiresAt: { $gt: new Date() }
  }).select('voiceChannelId');
  if (!session) return;

  if (
    oldState.channelId !== session.voiceChannelId &&
    newState.channelId !== session.voiceChannelId
  ) {
    return;
  }

  await refreshRadioPresence(guild, session.voiceChannelId);
}

module.exports = {
  countHumanParticipants,
  startRadioPresence,
  stopRadioPresence,
  refreshRadioPresence,
  updateRadioPresenceFromVoiceState
};
