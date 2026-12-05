// Duration parsing for commands like /mute — accepts shorthand ("10m", "2h",
// "1d") or a bare number, which is treated as minutes for backwards compatibility.

const UNIT_MS = {
  s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
  m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000,
  h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000,
  d: 86_400_000, day: 86_400_000, days: 86_400_000,
  w: 604_800_000, wk: 604_800_000, week: 604_800_000, weeks: 604_800_000
};

const MIN_MS = 60_000; // 1 minute
const MAX_MS = 28 * 86_400_000; // Discord's hard cap on timeouts

/**
 * Parse a duration string into milliseconds, clamped to Discord's timeout
 * bounds (1 minute – 28 days). Returns null if the input can't be parsed.
 */
function parseDuration(input) {
  if (!input) return null;
  const trimmed = input.trim().toLowerCase();

  let ms;
  if (/^\d+$/.test(trimmed)) {
    ms = parseInt(trimmed, 10) * UNIT_MS.m;
  } else {
    const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)$/);
    if (!match) return null;
    const unitMs = UNIT_MS[match[2]];
    if (!unitMs) return null;
    ms = Math.round(parseFloat(match[1]) * unitMs);
  }

  if (!Number.isFinite(ms) || ms < MIN_MS) return null;
  return Math.min(ms, MAX_MS);
}

/** Render milliseconds as a short human-readable label, e.g. "1 day 3 hours". */
function formatDuration(ms) {
  const totalMinutes = Math.round(ms / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const parts = [];
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`);
  if (hours) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (minutes || !parts.length) parts.push(`${minutes} minute${minutes === 1 ? '' : 's'}`);
  return parts.join(' ');
}

module.exports = { parseDuration, formatDuration, MIN_MS, MAX_MS };
