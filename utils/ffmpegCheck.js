const fs = require('fs');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;

function isFfmpegAvailable() {
  try {
    return fs.existsSync(ffmpegPath) && fs.statSync(ffmpegPath).isFile();
  } catch {
    return false;
  }
}

// Checked once at boot (whichever module requires this first) so a broken
// install is obvious in the logs immediately, not just as a buried ENOENT
// the first time someone tries to transcribe.
if (!isFfmpegAvailable()) {
  console.error(
    `[ffmpeg] Missing binary at "${ffmpegPath}" — voice transcription will not work.\n` +
    `[ffmpeg] This usually means the platform-specific @ffmpeg-installer package for this host's ` +
    `OS/architecture didn't get installed (e.g. "npm install --ignore-scripts", a restricted/offline ` +
    `host, or node_modules copied from a different machine/OS instead of installed on the host itself). ` +
    `Fix: on the host, delete node_modules and run "npm install" fresh there.`
  );
}

module.exports = { isFfmpegAvailable, ffmpegPath };
