const { Events } = require('discord.js');
const { updateRadioPresenceFromVoiceState } = require('../utils/radioPresence');
const { getSession } = require('../utils/voiceSession');

module.exports = {
  name: Events.VoiceStateUpdate,
  once: false,
  async execute(oldState, newState) {
    try {
      const session = getSession(newState.guild.id);
      const user = newState.member?.user;
      if (
        session?.type === 'radio' &&
        session.requiresConsent &&
        user &&
        !user.bot &&
        oldState.channelId === session.connection.joinConfig.channelId &&
        newState.channelId !== oldState.channelId
      ) {
        for (const purpose of ['transcription', 'website', 'recording']) {
          session.setRadioConsent(user.id, purpose, false);
        }
        session.consentPromptedUserIds?.delete(user.id);
      }

      await updateRadioPresenceFromVoiceState(oldState, newState);
      if (
        session?.type === 'radio' &&
        session.requiresConsent &&
        user &&
        !user.bot &&
        newState.channelId === session.connection.joinConfig.channelId &&
        oldState.channelId !== newState.channelId &&
        !session.canCaptureAudio(user.id)
      ) {
        await session.onConsentRequest?.(user.id);
      }
    } catch (err) {
      console.error('[radio] Voice-state processing failed:', err);
    }
  }
};
