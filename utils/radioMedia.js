const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ffmpegPath } = require('./ffmpegCheck');
const { RadioAudioMixer } = require('./radioAudioMixer');

const RECORDINGS_DIR = process.env.RADIO_RECORDINGS_DIR ||
  path.join(__dirname, '..', 'data', 'radio-recordings');

function createRecordingEncoder(mixer, outputPath, session) {
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0',
    '-codec:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3',
    '-y', outputPath
  ];
  const encoder = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  mixer.output.pipe(encoder.stdin);
  encoder.stderr.on('data', data => {
    console.error(`[radio] Audio encoder: ${data.toString().trim()}`);
  });
  encoder.stdin.on('error', err => {
    if (err.code !== 'EPIPE') console.error('[radio] Audio encoder input failed:', err);
  });
  encoder.on('error', err => {
    session.mediaError = err;
    console.error('[radio] Audio encoder failed:', err);
  });
  encoder.on('close', code => {
    if (code !== 0 && !session.mediaStopping) {
      session.mediaError = new Error(`Radio audio encoder exited with code ${code}.`);
      console.error('[radio] Audio encoder stopped unexpectedly:', session.mediaError.message);
    }
  });
  return encoder;
}

function waitForEncoderStart(encoder) {
  return new Promise((resolve, reject) => {
    encoder.once('spawn', resolve);
    encoder.once('error', reject);
  });
}

function createRadioMedia(session) {
  let recordingPath = null;
  if (session.recordingEnabled) {
    if (!session.recordingId) throw new Error('Radio recording ID is missing.');
    fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
    recordingPath = path.join(RECORDINGS_DIR, `${session.recordingId}.mp3`);
  }

  const media = {
    recordingMixer: session.recordingEnabled ? new RadioAudioMixer() : null,
    recordingEncoder: null,
    encoderStartPromise: null,
    recordingPath,
    recordedSpeakerIds: new Set(),
    closed: false
  };
  session.media = media;

  try {
    if (media.recordingMixer) {
      media.recordingEncoder = createRecordingEncoder(media.recordingMixer, media.recordingPath, session);
      media.encoderStartPromise = waitForEncoderStart(media.recordingEncoder);
    }
  } catch (err) {
    media.recordingMixer?.close();
    media.recordingEncoder?.kill('SIGTERM');
    throw err;
  }

  session.onPcmAudio = (userId, chunk) => {
    if (media.recordingMixer && session.recordingConsentIds.has(userId)) {
      media.recordingMixer.addAudio(userId, chunk);
      media.recordedSpeakerIds.add(userId);
    }
  };

  return media;
}

async function startRadioMedia(session) {
  const media = createRadioMedia(session);
  try {
    if (media.encoderStartPromise) await media.encoderStartPromise;
    return media;
  } catch (err) {
    await stopRadioMedia(session);
    throw err;
  }
}

async function waitForEncoder(encoder) {
  if (!encoder || encoder.exitCode !== null || encoder.signalCode !== null) return;
  await new Promise(resolve => {
    const timer = setTimeout(() => {
      encoder.kill('SIGTERM');
    }, 10_000);
    timer.unref();
    encoder.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function waitForAudioCapture(session) {
  const deadline = Date.now() + 2_000;
  while (session.activeStreams?.size && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  if (session.activeStreams?.size) {
    console.error('[radio] Some voice streams did not close before the media shutdown timeout.');
  }
  session.onPcmAudio = null;
}

async function stopRadioMedia(session) {
  const media = session && session.media;
  if (!media || media.closed) return null;
  media.closed = true;
  session.mediaStopping = true;

  await waitForAudioCapture(session);
  media.recordingMixer?.close();
  await waitForEncoder(media.recordingEncoder);

  return {
    recordingPath: media.recordedSpeakerIds.size ? media.recordingPath : null,
    recordedSpeakerIds: [...media.recordedSpeakerIds]
  };
}

module.exports = {
  startRadioMedia,
  stopRadioMedia,
  RECORDINGS_DIR
};
