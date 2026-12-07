const {
  joinVoiceChannel,
  EndBehaviorType,
  VoiceConnectionStatus,
  entersState,
  getVoiceConnection,
  generateDependencyReport
} = require('@discordjs/voice');
const prism = require('prism-media');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { Writable } = require('stream');
const { ffmpegPath } = require('./ffmpegCheck');
const OpenAI = require('openai');

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  timeout: 30_000,
  maxRetries: 1
});

const sessions = new Map();

const SILENCE_REMIND_MS = 4 * 60 * 1000;
const SILENCE_LEAVE_MS  = 5 * 60 * 1000;
const MIN_CHUNK_BYTES = 24_000; // about 125 ms of 48 kHz stereo s16le audio
const READY_TIMEOUT_MS = 30_000;
// Below this average loudness, treat the chunk as "nobody is actually
// speaking" (room noise / mic hiss / a stray pop Discord's own VAD let
// through) and skip Whisper entirely instead of risking a hallucinated word.
const SILENCE_DB_THRESHOLD = -50;
// Force a cutoff after this long of continuous speech so long, unbroken talking
// (typical in a sermon) still produces rolling live captions instead of one big
// chunk that only appears once the speaker finally pauses.
const MAX_CHUNK_MS = 4000;

// Words/phrases Whisper often hallucinates on silence/background noise/music
const GARBAGE = new Set([
  'you', 'the', 'a', 'i', 'uh', 'um', 'ah', 'oh', 'hmm', 'hm',
  'yeah', 'yes', 'no', 'okay', 'ok', 'mhm', 'mm', 'huh',
  'thank you', 'thanks', 'bye', 'hello', 'hi', 'hey',
  'subtitle', 'subtitles', 'www', 'http', 'amara.org',
  'thank you for watching', 'please subscribe', 'like and subscribe',
  'music', 'music playing', 'applause', 'laughter', 'silence',
  '[music]', '[applause]', '[laughter]', '[silence]', '[blank_audio]',
  '(music)', '(applause)', '(laughter)', '♪', '♪♪', '♪ ♪'
]);

function isGarbage(text) {
  if (!text) return true;
  const cleaned = text.trim().toLowerCase().replace(/[.,!?;:'"]/g, '');
  if (cleaned.length < 8) return true;          // too short
  if (GARBAGE.has(cleaned)) return true;        // single known filler
  // bracketed non-speech tags Whisper emits for music/noise, e.g. "[Music]"
  if (/^[\[(][a-z ]+[\])]$/.test(cleaned)) return true;
  // mostly the same word repeated
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= 2 && words.every(w => w.length <= 3)) return true;
  return false;
}

// Average loudness (dBFS) of a raw s16le PCM file. -Infinity for dead silence.
function averageDb(pcmPath) {
  const buf = fs.readFileSync(pcmPath);
  const sampleCount = buf.length >> 1;
  if (sampleCount === 0) return -Infinity;

  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = buf.readInt16LE(i * 2);
    sumSquares += sample * sample;
  }

  const rms = Math.sqrt(sumSquares / sampleCount) / 32768;
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

function getSession(guildId) {
  return sessions.get(guildId);
}

function clearSilenceTimers(session) {
  if (session.remindTimer) { clearTimeout(session.remindTimer); session.remindTimer = null; }
  if (session.leaveTimer) { clearTimeout(session.leaveTimer); session.leaveTimer = null; }
}

function resetSilenceTimers(session) {
  clearSilenceTimers(session);
  session.lastSpeechAt = Date.now();

  session.remindTimer = setTimeout(() => {
    if (!sessions.has(session.guildId)) return;
    if (typeof session.onSilenceRemind === 'function') session.onSilenceRemind();
  }, SILENCE_REMIND_MS);

  session.leaveTimer = setTimeout(() => {
    if (!sessions.has(session.guildId)) return;
    if (typeof session.onSilenceLeave === 'function') session.onSilenceLeave();
  }, SILENCE_LEAVE_MS);
}

// Clean the raw mic capture before it reaches Whisper: cut everything outside
// the human speech band, remove steady-state background noise (fans, hum,
// music bleed), gate out the trailing reverb/PA-echo decay between words —
// common in a church room where a pastor's mic feeds a PA system that then
// bleeds back into the recording mic — and normalize loudness so quiet
// speakers aren't drowned out.
function pcmToWav(pcmPath) {
  const wavPath = pcmPath.replace('.pcm', '.wav');
  execFileSync(ffmpegPath, [
    '-y', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcmPath,
    '-af', 'highpass=f=100,lowpass=f=8000,afftdn=nf=-25,agate=threshold=0.02:ratio=9:attack=3:release=150,dynaudnorm=f=150:g=15',
    '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', '-f', 'wav',
    wavPath
  ], { stdio: 'ignore' });
  const header = Buffer.alloc(12);
  const descriptor = fs.openSync(wavPath, 'r');
  let bytesRead;
  try {
    bytesRead = fs.readSync(descriptor, header, 0, header.length, 0);
  } finally {
    fs.closeSync(descriptor);
  }
  const wavSize = fs.statSync(wavPath).size;
  if (
    wavSize <= 44 ||
    bytesRead !== header.length ||
    header.toString('ascii', 0, 4) !== 'RIFF' ||
    header.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new Error('Audio conversion did not produce a valid WAV file');
  }
  return wavPath;
}

// A PA speaker feeding back into the recording mic (common with a pastor's
// handheld/lapel mic in a church room) often makes Whisper transcribe the
// same phrase twice in a row — collapse an exact immediate repeat to one copy.
function collapseEcho(text) {
  const words = text.trim().split(/\s+/);
  const half = Math.floor(words.length / 2);
  if (half < 2) return text;

  const firstHalf = words.slice(0, half).join(' ').toLowerCase();
  const secondHalf = words.slice(half, half * 2).join(' ').toLowerCase();
  if (firstHalf !== secondHalf) return text;

  const collapsed = words.slice(0, half).join(' ');
  const remainder = words.slice(half * 2).join(' ');
  return remainder ? `${collapsed} ${remainder}` : collapsed;
}

async function transcribeChunk(pcmPath) {
  try {
    const wavPath = pcmToWav(pcmPath);
    const resp = await openai.audio.transcriptions.create({
      file: fs.createReadStream(wavPath),
      model: 'gpt-4o-transcribe',
      // Locking the language stops it from mis-detecting the language entirely
      // on short, strongly-accented clips (a common failure mode) — it doesn't
      // restrict which English accents/dialects it can understand.
      language: 'en',
      temperature: 0
    });
    const text = (resp.text || '').trim();
    return text ? collapseEcho(text) : text;
  } catch (err) {
    const status = err.status ? `HTTP ${err.status}` : err.code || 'unknown error';
    console.error(`Live chunk transcription failed (${status}):`, err.message);
    return null;
  }
}

/**
 * Capture one user's audio and transcribe it as soon as a chunk is ready.
 * A chunk ends either on a natural pause (AfterSilence) or, if the person
 * keeps talking past MAX_CHUNK_MS, on a forced cutoff — and if they're still
 * speaking when that happens, capture immediately resumes. That's what makes
 * captions roll in every few seconds during continuous speech instead of
 * only appearing once the speaker finally stops.
 */
function captureSpeaker(session, receiver, sessionDir, userId) {
  session.activeStreams.add(userId);

  const opusStream = receiver.subscribe(userId, {
    end: { behavior: EndBehaviorType.AfterSilence, duration: 1200 }
  });

  const decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
  const pcmStream = opusStream.pipe(decoder);

  const filePath = path.join(sessionDir, `${userId}-${Date.now()}.pcm`);
  const transcriptionAllowed = !session.requiresConsent ||
    session.transcriptionConsentIds.has(userId);
  const writeStream = transcriptionAllowed
    ? fs.createWriteStream(filePath)
    : new Writable({ write(chunk, encoding, callback) { callback(); } });
  const capture = { opusStream, decoder, pcmStream, writeStream, transcriptionAllowed };
  session.speakerCaptures.set(userId, capture);
  let forcedCutoff = false;
  let chunkTimer;
  let chunkFinished = false;
  let resolveChunk;
  const chunkTask = new Promise(resolve => { resolveChunk = resolve; });
  session.pendingChunkTasks.add(chunkTask);

  const finishChunk = async () => {
    if (chunkFinished) return;
    chunkFinished = true;
    clearTimeout(chunkTimer);
    session.activeStreams.delete(userId);
    if (session.speakerCaptures.get(userId) === capture) {
      session.speakerCaptures.delete(userId);
    }

    try {
      // Still talking past the cutoff — keep listening right away so no audio is lost.
      if (
        forcedCutoff &&
        session.speakingUsers.has(userId) &&
        sessions.has(session.guildId) &&
        (!session.canCaptureAudio || session.canCaptureAudio(userId))
      ) {
        captureSpeaker(session, receiver, sessionDir, userId);
      }

      const stats = fs.existsSync(filePath) ? fs.statSync(filePath) : null;
      const size = stats ? stats.size : 0;
      console.log(`[voice] Chunk finished for ${userId}, size=${size}`);

      if (
        !capture.transcriptionAllowed ||
        (session.requiresConsent && !session.transcriptionConsentIds.has(userId))
      ) {
        if (stats) fs.unlinkSync(filePath);
        return;
      }

      if (size <= MIN_CHUNK_BYTES) {
        try { fs.unlinkSync(filePath); } catch (err) {
          console.error('[voice] Could not remove short audio chunk:', err.message);
        }
        return;
      }

      const db = averageDb(filePath);
      if (db < SILENCE_DB_THRESHOLD) {
        console.log(`[voice] Skipped near-silent chunk for ${userId} (${db.toFixed(1)} dBFS)`);
        try { fs.unlinkSync(filePath); } catch (err) {
          console.error('[voice] Could not remove silent audio chunk:', err.message);
        }
        return;
      }

      const chunk = {
        userId,
        filePath,
        endedAt: Date.now(),
        transcriptStatus: 'pending',
        transcriptText: '',
        transcriptAccepted: false
      };
      session.speakingOrder.push(chunk);

      const text = await transcribeChunk(filePath);
      chunk.transcriptStatus = text === null ? 'failed' : 'complete';
      chunk.transcriptText = text || '';
      chunk.transcriptAccepted = Boolean(text && !isGarbage(text));
      console.log(`[voice] Transcript for ${userId}: ${text ? text.slice(0, 100) : '(empty)'}`);

      if (!chunk.transcriptAccepted) {
        console.log(`[voice] Filtered transcript: "${text || ''}"`);
        return;
      }

      session.liveLines.push({ userId, text, at: chunk.endedAt, filePath });
      if (typeof session.onLiveTranscript === 'function') {
        try {
          const callbackResult = session.onLiveTranscript(userId, text);
          if (callbackResult && typeof callbackResult.catch === 'function') {
            callbackResult.catch(err => console.error('[voice] Live transcript callback failed:', err));
          }
        } catch (err) {
          console.error('[voice] Live transcript callback failed:', err);
        }
      }
    } catch (err) {
      console.error(`[voice] Could not process audio chunk for ${userId}:`, err);
    } finally {
      session.pendingChunkTasks.delete(chunkTask);
      resolveChunk();
    }
  };

  writeStream.once('finish', finishChunk);
  // A disconnect can close the stream before its normal finish event. Process
  // any flushed audio rather than silently dropping the final speech segment.
  writeStream.once('close', finishChunk);
  writeStream.on('error', err => console.error('[voice] write error:', err));
  pcmStream.on('error', err => {
    console.error('[voice] pcm/decode error:', err);
    writeStream.destroy(err);
  });
  opusStream.on('error', err => {
    console.error('[voice] opus stream error:', err);
    writeStream.destroy(err);
  });

  pcmStream.on('data', chunk => {
    try {
      session.onPcmAudio?.(userId, chunk);
    } catch (err) {
      console.error('[voice] Radio audio callback failed:', err);
    }
  });

  pcmStream.pipe(writeStream);
  capture.stopTranscription = () => {
    capture.transcriptionAllowed = false;
    if (!writeStream.destroyed) writeStream.destroy();
  };
  chunkTimer = setTimeout(() => {
    forcedCutoff = true;
    // Unpipe first and end the decoder manually — destroying opusStream directly
    // would NOT propagate through the pipe chain, so writeStream would never
    // reach 'finish' and this chunk (and all chunking after it) would stall.
    opusStream.unpipe(decoder);
    decoder.end();
    opusStream.destroy();
  }, MAX_CHUNK_MS);
}

/**
 * Join voice and wait until Ready (or throw).
 * Requires @discordjs/voice >= 0.19 and @snazzah/davey (DAVE E2EE mandatory since 2026).
 */
async function startSession(voiceChannel, startedByUser, callbacks = {}, type = 'transcribe') {
  const guildId = voiceChannel.guild.id;

  // Destroy any existing connection for this guild first
  const existing = getVoiceConnection(guildId);
  if (existing) {
    try { existing.destroy(); } catch {}
  }
  if (sessions.has(guildId)) {
    stopSession(guildId);
  }

  // Log dependency report once (helps debug missing DAVE / opus)
  if (!startSession._depsLogged) {
    try {
      console.log('[voice] Dependency report:\n' + generateDependencyReport());
    } catch (e) {
      console.warn('[voice] Could not generate dependency report:', e.message);
    }
    startSession._depsLogged = true;
  }

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: guildId,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    selfDeaf: false,
    // selfMute blocks ALL outgoing audio at the connection level, not just
    // the mic — aivoice sessions need to actually be heard when they speak,
    // so only stay self-muted for pure-listening (transcribe) sessions.
    selfMute: type !== 'aivoice'
  });

  const sessionDir = path.join(os.tmpdir(), `transcribe-${guildId}-${Date.now()}`);
  fs.mkdirSync(sessionDir, { recursive: true });

  const session = {
    guildId,
    type,
    connection,
    dir: sessionDir,
    startedAt: Date.now(),
    lastSpeechAt: Date.now(),
    startedBy: startedByUser.id,
    activeStreams: new Set(),
    speakerCaptures: new Map(),
    speakingUsers: new Set(),
    recognizedSpeakers: new Set(),
    speakingOrder: [],
    pendingChunkTasks: new Set(),
    liveLines: [],
    remindTimer: null,
    leaveTimer: null,
    onNewSpeaker: callbacks.onNewSpeaker || null,
    onConsentRequest: callbacks.onConsentRequest || null,
    onPcmAudio: callbacks.onPcmAudio || null,
    canCaptureAudio: callbacks.canCaptureAudio || null,
    requiresConsent: callbacks.requiresConsent || false,
    onLiveTranscript: callbacks.onLiveTranscript || null,
    onSilenceRemind: callbacks.onSilenceRemind || null,
    onSilenceLeave: callbacks.onSilenceLeave || null,
    onDisconnect: callbacks.onDisconnect || null
  };
  session.stopSpeakerCapture = userId => {
    const capture = session.speakerCaptures.get(userId);
    if (!capture) return;
    capture.opusStream.unpipe(capture.decoder);
    capture.opusStream.destroy();
    capture.decoder.destroy();
    capture.writeStream.destroy();
  };
  session.stopTranscriptionCapture = userId => {
    const capture = session.speakerCaptures.get(userId);
    capture?.stopTranscription?.();
  };
  if (typeof callbacks.initializeSession === 'function') {
    callbacks.initializeSession(session);
  }

  connection.on('stateChange', (oldState, newState) => {
    console.log(`[voice] ${guildId} ${oldState.status} -> ${newState.status}`);
  });

  connection.on('error', err => console.error('[voice] connection error:', err));

  // Wait until Ready — DAVE handshake needs a bit more time on some hosts
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, READY_TIMEOUT_MS);
    console.log(`[voice] Connected and ready in guild ${guildId}`);
  } catch (err) {
    console.error('[voice] Failed to become Ready:', err.message);
    try { connection.destroy(); } catch {}
    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch {}
    throw new Error(
      'Voice connection timed out. ' +
      'Ensure Node >= 22.12, @discordjs/voice >= 0.19, and @snazzah/davey are installed. ' +
      'Also check outbound UDP is allowed on the host.'
    );
  }

  // Handle unexpected disconnects
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000)
      ]);
      // Reconnecting — leave it alone
    } catch {
      if (getSession(guildId) !== session) return;
      console.warn(`[voice] Real disconnect in guild ${guildId}, destroying`);
      const stopped = stopSession(guildId);
      if (typeof session.onDisconnect === 'function') {
        try {
          await session.onDisconnect(stopped);
        } catch (err) {
          console.error(`[voice] Disconnect cleanup failed for guild ${guildId}:`, err);
        }
      } else {
        cleanupSession(stopped);
      }
    }
  });

  const receiver = connection.receiver;

  receiver.speaking.on('start', userId => {
    console.log(`[voice] Speaking start: ${userId}`);
    resetSilenceTimers(session);
    session.speakingUsers.add(userId);

    const canCaptureAudio = !session.canCaptureAudio || session.canCaptureAudio(userId);
    if (!canCaptureAudio) {
      if (typeof session.onConsentRequest === 'function') {
        Promise.resolve(session.onConsentRequest(userId)).catch(err => {
          console.error('[voice] Could not request Radio audio consent:', err);
        });
      }
      return;
    }

    const canTranscribe = !session.requiresConsent ||
      session.transcriptionConsentIds.has(userId);
    if (canTranscribe && !session.recognizedSpeakers.has(userId)) {
      session.recognizedSpeakers.add(userId);
      if (typeof session.onNewSpeaker === 'function') {
        Promise.resolve(session.onNewSpeaker(userId)).catch(err => {
          console.error('[voice] Could not announce speaker:', err);
        });
      }
    }

    if (session.activeStreams.has(userId)) return;
    captureSpeaker(session, receiver, sessionDir, userId);
  });

  receiver.speaking.on('end', userId => {
    console.log(`[voice] Speaking end: ${userId}`);
    session.speakingUsers.delete(userId);
  });

  resetSilenceTimers(session);
  sessions.set(guildId, session);
  return session;
}

function stopSession(guildId) {
  const session = sessions.get(guildId);
  if (!session) return null;
  clearSilenceTimers(session);
  if (session.capTimer) {
    clearTimeout(session.capTimer);
    session.capTimer = null;
  }
  try { session.connection.destroy(); } catch (err) { console.error('[voice] destroy error:', err); }
  sessions.delete(guildId);
  return session;
}

async function waitForSessionChunks(session) {
  while (session && session.pendingChunkTasks && session.pendingChunkTasks.size) {
    await Promise.allSettled([...session.pendingChunkTasks]);
  }
}

/**
 * Joins voice WITHOUT setting up the listening/capture pipeline — for
 * speak-only use (e.g. delivering a full sermon) where there's nothing to
 * transcribe and running Whisper the whole time would just be wasted cost.
 * Uses the same `sessions` map as startSession, so getSession/stopSession/
 * cleanupSession all work on it identically.
 */
async function startLightSession(voiceChannel, startedByUser, type) {
  const guildId = voiceChannel.guild.id;

  const existing = getVoiceConnection(guildId);
  if (existing) {
    try { existing.destroy(); } catch {}
  }
  if (sessions.has(guildId)) {
    stopSession(guildId);
  }

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    selfDeaf: true, // not listening, so no need to receive audio at all
    selfMute: false // needs to actually be heard
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, READY_TIMEOUT_MS);
  } catch (err) {
    console.error('[voice] Light session failed to become Ready:', err.message);
    try { connection.destroy(); } catch {}
    throw new Error(
      'Voice connection timed out. ' +
      'Ensure Node >= 22.12, @discordjs/voice >= 0.19, and @snazzah/davey are installed. ' +
      'Also check outbound UDP is allowed on the host.'
    );
  }

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000)
      ]);
    } catch {
      stopSession(guildId);
    }
  });

  const session = {
    guildId,
    type,
    connection,
    dir: null,
    startedAt: Date.now(),
    startedBy: startedByUser.id
  };

  sessions.set(guildId, session);
  return session;
}

function cleanupSession(session) {
  if (session && session.dir) {
    fs.rm(session.dir, { recursive: true, force: true }, () => {});
  }
}

module.exports = {
  startSession,
  startLightSession,
  stopSession,
  getSession,
  cleanupSession,
  waitForSessionChunks,
  transcribeChunk,
  isGarbage
};
