const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeRadioConsents } = require('../utils/radioConsent');

function createSession(options = {}) {
  const stopped = [];
  const session = {
    guildId: 'guild',
    stopSpeakerCapture: userId => stopped.push(userId),
    stopTranscriptionCapture: userId => stopped.push(`transcription:${userId}`)
  };
  initializeRadioConsents(session, {
    recordingEnabled: options.recordingEnabled || false
  });
  return { session, stopped };
}

test('Radio does not capture audio until the participant opts into a purpose', () => {
  const { session } = createSession({ recordingEnabled: true });

  assert.equal(session.canCaptureAudio('speaker'), false);
  session.setRadioConsent('speaker', 'recording', true);
  assert.equal(session.canCaptureAudio('speaker'), true);
  assert.equal(session.transcriptionConsentIds.has('speaker'), false);
});

test('Withdrawing the final consent stops active speaker capture', () => {
  const { session, stopped } = createSession({ recordingEnabled: true });
  session.setRadioConsent('speaker', 'transcription', true);
  session.setRadioConsent('speaker', 'recording', true);
  session.setRadioConsent('speaker', 'transcription', false);
  assert.equal(session.canCaptureAudio('speaker'), true);
  session.setRadioConsent('speaker', 'recording', false);

  assert.equal(session.canCaptureAudio('speaker'), false);
  assert.deepEqual(stopped, ['transcription:speaker', 'speaker']);
});
