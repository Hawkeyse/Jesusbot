const { Readable } = require('stream');
const OpenAI = require('openai');
const {
  createAudioPlayer,
  createAudioResource,
  StreamType,
  AudioPlayerStatus,
  NoSubscriberBehavior
} = require('@discordjs/voice');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// "onyx" — a deep, warm, natural-sounding male voice. Override with
// OPENAI_TTS_VOICE (alloy, ash, ballad, coral, echo, fable, onyx, nova,
// sage, shimmer, verse) if a different one is preferred.
const VOICE = process.env.OPENAI_TTS_VOICE || 'onyx';

// gpt-4o-mini-tts (unlike tts-1/tts-1-hd) follows `instructions` for tone/
// pacing, which is what actually makes the warmth/reactions built into the
// bot's prompts land as genuine-sounding delivery instead of flat reading.
const DELIVERY_INSTRUCTIONS =
  'Speak like a warm, unhurried, caring pastor talking with someone in person — not a narrator reading ' +
  'a script. Calm pacing, natural human inflection, real warmth. Let genuine reactions in the text ' +
  '(laughter, a sigh, surprise) come through naturally rather than being read flatly.';

// Same expressive model, but pushed as hard as possible toward an actual
// melodic performance instead of speech — used when someone asks the bot to
// sing (a hymn, worship chorus, etc.) rather than just say the words. This
// is still a TTS model, not a dedicated music/singing model, so the more
// concrete and physical the instructions (breath, stretched vowels, rising/
// falling pitch, vibrato), the closer it lands to a real human singing
// voice instead of expressive speech.
const SINGING_INSTRUCTIONS =
  'You are SINGING this out loud, a cappella, like a real, warm human voice leading worship — not reading ' +
  'or reciting it, actually singing a clear melody. Hold and stretch the vowels on long or emphasized ' +
  "words the way a singer does (\"Aaa-ma-zing graaace\"), let your pitch rise and fall across each line " +
  'like a real hymn tune instead of flat spoken cadence, add a gentle, natural vibrato and warmth the way ' +
  'a genuine singing voice wavers with feeling, and breathe between phrases like a real singer, not a flat ' +
  'monotone reading. Slow, reverent, unhurried tempo throughout — never rapped, never spoken-word.';

// Real singing sits noticeably slower than natural speech — the OpenAI TTS
// `speed` param gives the model room to actually hold notes instead of
// rushing through the lyrics like a spoken sentence.
const SINGING_SPEED = 0.85;

// One player + queue per guild, so if someone talks again while the bot is
// still speaking, replies play back-to-back instead of overlapping/cutting
// each other off.
const players = new Map();

async function synthesizeSpeech(text, { sing = false } = {}) {
  const response = await openai.audio.speech.create({
    model: 'gpt-4o-mini-tts',
    voice: VOICE,
    input: text.slice(0, 4000),
    instructions: sing ? SINGING_INSTRUCTIONS : DELIVERY_INSTRUCTIONS,
    response_format: 'mp3',
    ...(sing ? { speed: SINGING_SPEED } : {})
  });

  return Buffer.from(await response.arrayBuffer());
}

function getPlayerState(guildId, connection) {
  let state = players.get(guildId);
  if (state) return state;

  const player = createAudioPlayer({
    behaviors: { noSubscriber: NoSubscriberBehavior.Play }
  });
  connection.subscribe(player);

  state = { player, queue: [], playing: false };

  player.on(AudioPlayerStatus.Idle, () => {
    state.playing = false;
    playNext(guildId);
  });
  player.on('error', err => {
    console.error('[tts] Playback error:', err.message);
    state.playing = false;
    playNext(guildId);
  });

  players.set(guildId, state);
  return state;
}

function playNext(guildId) {
  const state = players.get(guildId);
  if (!state || state.playing || state.queue.length === 0) return;

  const buffer = state.queue.shift();
  const resource = createAudioResource(Readable.from(buffer), { inputType: StreamType.Arbitrary });
  state.playing = true;
  state.player.play(resource);
}

/**
 * Synthesizes `text` and queues it for playback on the given voice connection.
 * Pass `{ sing: true }` to have it actually sung rather than spoken.
 */
async function speakInVoice(connection, guildId, text, { sing = false } = {}) {
  const buffer = await synthesizeSpeech(text, { sing });
  const state = getPlayerState(guildId, connection);
  state.queue.push(buffer);
  playNext(guildId);
}

/** Stops and clears any queued/playing speech for a guild — call this on session end. */
function stopVoicePlayback(guildId) {
  const state = players.get(guildId);
  if (!state) return;
  state.queue = [];
  try { state.player.stop(); } catch {}
  players.delete(guildId);
}

/**
 * Resolves once everything queued for this guild has actually finished
 * playing (not just been queued) — or immediately if playback was stopped.
 * Used by long multi-segment speech (e.g. a full sermon) to know when it's
 * actually safe to disconnect.
 */
function waitForPlaybackDrain(guildId, pollMs = 1000) {
  return new Promise(resolve => {
    const check = () => {
      const state = players.get(guildId);
      if (!state || (!state.playing && state.queue.length === 0)) {
        resolve();
        return;
      }
      setTimeout(check, pollMs);
    };
    check();
  });
}

module.exports = { speakInVoice, stopVoicePlayback, waitForPlaybackDrain };
