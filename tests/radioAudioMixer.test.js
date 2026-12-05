const test = require('node:test');
const assert = require('node:assert/strict');
const { FRAME_BYTES, RadioAudioMixer, mixPcmFrames } = require('../utils/radioAudioMixer');

function pcmFrame(sample) {
  const frame = Buffer.alloc(FRAME_BYTES);
  for (let offset = 0; offset < FRAME_BYTES; offset += 2) {
    frame.writeInt16LE(sample, offset);
  }
  return frame;
}

test('Radio audio mixer combines speakers and clips instead of overflowing', () => {
  const mixed = mixPcmFrames([pcmFrame(24000), pcmFrame(16000)]);

  assert.equal(mixed.readInt16LE(0), 32767);
  assert.equal(mixed.length, FRAME_BYTES);
});

test('Radio audio mixer only includes audio from explicitly enabled speakers', () => {
  const mixer = new RadioAudioMixer();
  try {
    mixer.addAudio('not-consented', pcmFrame(12000));
    mixer.setSpeakerEnabled('consented', true);
    mixer.addAudio('consented', pcmFrame(7000));
    mixer.writeFrame();

    const mixed = mixer.output.read(FRAME_BYTES);
    assert.equal(mixed.readInt16LE(0), 7000);
  } finally {
    mixer.close();
  }
});
