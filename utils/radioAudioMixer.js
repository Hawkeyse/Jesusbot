const { PassThrough } = require('stream');

const SAMPLE_BYTES = 2;
const CHANNELS = 2;
const SAMPLE_RATE = 48_000;
const FRAME_DURATION_MS = 20;
const SAMPLES_PER_FRAME = SAMPLE_RATE * FRAME_DURATION_MS / 1000 * CHANNELS;
const FRAME_BYTES = SAMPLES_PER_FRAME * SAMPLE_BYTES;
const MAX_QUEUED_FRAMES = 50;

function mixPcmFrames(frames) {
  const mixed = new Int32Array(SAMPLES_PER_FRAME);
  for (const frame of frames) {
    if (!frame) continue;
    const sampleCount = Math.min(frame.length, FRAME_BYTES) / SAMPLE_BYTES;
    for (let index = 0; index < sampleCount; index += 1) {
      mixed[index] += frame.readInt16LE(index * SAMPLE_BYTES);
    }
  }

  const output = Buffer.allocUnsafe(FRAME_BYTES);
  for (let index = 0; index < SAMPLES_PER_FRAME; index += 1) {
    const sample = Math.max(-32768, Math.min(32767, mixed[index]));
    output.writeInt16LE(sample, index * SAMPLE_BYTES);
  }
  return output;
}

class RadioAudioMixer {
  constructor() {
    this.speakers = new Map();
    this.output = new PassThrough({ highWaterMark: FRAME_BYTES * 25 });
    this.timer = setInterval(() => this.writeFrame(), FRAME_DURATION_MS);
    this.timer.unref();
  }

  setSpeakerEnabled(userId, enabled) {
    if (!enabled) {
      this.speakers.delete(userId);
      return;
    }
    if (!this.speakers.has(userId)) {
      this.speakers.set(userId, { pending: Buffer.alloc(0), frames: [] });
    }
  }

  addAudio(userId, chunk) {
    const speaker = this.speakers.get(userId);
    if (!speaker || !chunk.length) return;

    speaker.pending = speaker.pending.length
      ? Buffer.concat([speaker.pending, chunk])
      : Buffer.from(chunk);

    while (speaker.pending.length >= FRAME_BYTES) {
      speaker.frames.push(speaker.pending.subarray(0, FRAME_BYTES));
      speaker.pending = speaker.pending.subarray(FRAME_BYTES);
      if (speaker.frames.length > MAX_QUEUED_FRAMES) speaker.frames.shift();
    }
  }

  writeFrame() {
    if (this.output.destroyed || this.output.writableEnded) return;
    const frames = [];
    for (const speaker of this.speakers.values()) {
      frames.push(speaker.frames.shift() || null);
    }
    this.output.write(mixPcmFrames(frames));
  }

  close() {
    clearInterval(this.timer);
    this.speakers.clear();
    this.output.end();
  }
}

module.exports = {
  FRAME_BYTES,
  RadioAudioMixer,
  mixPcmFrames
};
