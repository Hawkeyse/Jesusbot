const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const emojiRegex = require('emoji-regex');

const IMAGE_DIR = path.join(__dirname, '..', 'assets', 'images');
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');

GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Regular.ttf'), 'Inter');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Bold.ttf'), 'Inter Bold');

const imageCache = new Map();
const emojiImageCache = new Map();
let logoPromise;

function emojiUrl(emoji) {
  const customMatch = emoji.match(/^<a?:([a-zA-Z0-9_]{2,32}):(\d{17,20})>$/);
  if (customMatch) {
    const extension = emoji.startsWith('<a:') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/emojis/${customMatch[2]}.${extension}?size=96`;
  }

  const codepoints = [...emoji]
    .map(character => character.codePointAt(0).toString(16))
    .filter(codepoint => codepoint !== 'fe0f')
    .join('-');
  return `https://cdn.jsdelivr.net/gh/jdecked/twemoji@16.0.1/assets/72x72/${codepoints}.png`;
}

async function loadEmoji(emoji) {
  const url = emojiUrl(emoji);
  if (!emojiImageCache.has(url)) {
    emojiImageCache.set(url, (async () => {
      const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
      if (!response.ok) throw new Error(`Emoji image request failed with HTTP ${response.status}`);
      return loadImage(Buffer.from(await response.arrayBuffer()));
    })());
  }
  try {
    return await emojiImageCache.get(url);
  } catch (error) {
    emojiImageCache.delete(url);
    throw error;
  }
}

async function tokenizeText(text) {
  const customEmoji = '<a?:[a-zA-Z0-9_]{2,32}:\\d{17,20}>';
  const matcher = new RegExp(`${customEmoji}|${emojiRegex().source}`, 'g');
  const matches = [...text.matchAll(matcher)];
  const images = [];
  for (let index = 0; index < matches.length; index += 10) {
    images.push(...await Promise.all(
      matches.slice(index, index + 10).map(match => loadEmoji(match[0]))
    ));
  }

  const runs = [];
  let cursor = 0;

  for (const [index, match] of matches.entries()) {
    if (match.index > cursor) {
      runs.push({ type: 'text', value: text.slice(cursor, match.index).toUpperCase() });
    }
    runs.push({ type: 'emoji', image: images[index] });
    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) {
    runs.push({ type: 'text', value: text.slice(cursor).toUpperCase() });
  }
  return runs;
}

function measureRuns(ctx, runs, emojiSize) {
  return runs.reduce((width, run) =>
    width + (run.type === 'emoji' ? emojiSize : ctx.measureText(run.value).width), 0);
}

function appendTextRun(runs, value) {
  const previous = runs[runs.length - 1];
  if (previous?.type === 'text') previous.value += value;
  else runs.push({ type: 'text', value });
}

function wrapParagraph(ctx, runs, maxWidth, emojiSize) {
  const lines = [];
  let line = [];

  for (const run of runs) {
    if (run.type === 'emoji') {
      if (line.length && measureRuns(ctx, [...line, run], emojiSize) > maxWidth) {
        lines.push(line);
        line = [];
      }
      line.push(run);
      continue;
    }

    for (const token of run.value.match(/\s+|\S+/g) || []) {
      if (/^\s+$/.test(token)) {
        if (line.length) appendTextRun(line, token);
        continue;
      }
      if (line.length && measureRuns(ctx, [...line, { type: 'text', value: token }], emojiSize) > maxWidth) {
        lines.push(line);
        line = [];
      }
      appendTextRun(line, token);
    }
  }

  if (line.length) lines.push(line);
  return lines;
}

async function wrapText(ctx, text, maxWidth, emojiSize) {
  const lines = [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  for (let index = 0; index < paragraphs.length; index += 1) {
    if (index) lines.push([]);
    if (!paragraphs[index].trim()) continue;
    lines.push(...wrapParagraph(ctx, await tokenizeText(paragraphs[index]), maxWidth, emojiSize));
  }
  return lines;
}

function drawRuns(ctx, runs, x, y, emojiSize) {
  let cursorX = x;
  for (const run of runs) {
    if (run.type === 'emoji') {
      ctx.drawImage(run.image, cursorX, y - emojiSize * 0.88, emojiSize, emojiSize);
      cursorX += emojiSize;
    } else {
      ctx.fillText(run.value, cursorX, y);
      cursorX += ctx.measureText(run.value).width;
    }
  }
}

async function getBackground(color) {
  if (!imageCache.has(color)) {
    imageCache.set(color, loadImage(path.join(IMAGE_DIR, `${color} quote.png`)));
  }
  return imageCache.get(color);
}

async function getLogo() {
  if (!logoPromise) {
    logoPromise = loadImage(path.join(IMAGE_DIR, 'black and white jesusbot logo.png'));
  }
  return logoPromise;
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawPoweredBy(ctx, width, height, logo) {
  const scale = width / 3500;
  const pillWidth = 860 * scale;
  const pillHeight = 112 * scale;
  const pillX = (width - pillWidth) / 2;
  const pillY = height - 220 * scale;
  const logoSize = 70 * scale;
  const gap = 26 * scale;
  const fontSize = 30 * scale;
  const letterSpacing = 2.4 * scale;
  const label = 'POWERED BY JESUSBOT';

  ctx.save();
  ctx.shadowColor = 'rgba(17, 24, 39, 0.13)';
  ctx.shadowBlur = 20 * scale;
  ctx.shadowOffsetY = 7 * scale;
  drawRoundedRect(ctx, pillX, pillY, pillWidth, pillHeight, pillHeight / 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  ctx.font = `${fontSize}px "Inter Bold"`;
  const textWidth = [...label].reduce(
    (total, character) => total + ctx.measureText(character).width,
    0
  ) + (label.length - 1) * letterSpacing;
  const groupWidth = logoSize + gap + textWidth;
  const groupX = (width - groupWidth) / 2;
  ctx.drawImage(logo, groupX, pillY + (pillHeight - logoSize) / 2, logoSize, logoSize);

  ctx.fillStyle = '#374151';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let textX = groupX + logoSize + gap;
  const textY = pillY + pillHeight / 2;
  for (const character of label) {
    ctx.fillText(character, textX, textY);
    textX += ctx.measureText(character).width + letterSpacing;
  }
}

async function generateCustomQuoteCard({ text, displayName, serverName, color }) {
  const [background, logo] = await Promise.all([getBackground(color), getLogo()]);
  const canvas = createCanvas(background.width, background.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(background, 0, 0);

  const textX = background.width * 0.20;
  const maxWidth = background.width * 0.61;
  const maxHeight = background.height * 0.34;
  let fontSize = 145;
  let lines = [];
  let lineHeight = 138;

  while (fontSize >= 36) {
    ctx.font = `${fontSize}px "Inter Bold"`;
    lines = await wrapText(ctx, text, maxWidth, fontSize);
    lineHeight = Math.round(fontSize * 1.18);
    if (lines.length * lineHeight <= maxHeight) break;
    fontSize -= 2;
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#111827';

  ctx.font = `${fontSize}px "Inter Bold"`;
  const blockHeight = lines.length * lineHeight;
  const startY = background.height * 0.295 + (maxHeight - blockHeight) / 2 + lineHeight * 0.82;
  lines.forEach((line, index) => {
    drawRuns(ctx, line, textX, startY + index * lineHeight, fontSize);
  });

  const lastQuoteBaseline = startY + (lines.length - 1) * lineHeight;
  const attributionY = Math.max(
    background.height * 0.73,
    lastQuoteBaseline + lineHeight * 1.05
  );
  let nameSize = 52;
  ctx.font = `${nameSize}px "Inter Bold"`;
  while (ctx.measureText(displayName).width > maxWidth && nameSize > 30) {
    nameSize -= 2;
    ctx.font = `${nameSize}px "Inter Bold"`;
  }
  ctx.fillText(displayName, textX, attributionY);

  let serverSize = 42;
  ctx.font = `${serverSize}px "Inter"`;
  ctx.fillStyle = '#808080';
  while (ctx.measureText(serverName).width > maxWidth && serverSize > 24) {
    serverSize -= 2;
    ctx.font = `${serverSize}px "Inter"`;
  }
  ctx.fillText(serverName, textX, attributionY + serverSize * 1.35);

  drawPoweredBy(ctx, background.width, background.height, logo);

  return canvas.toBuffer('image/png');
}

module.exports = { generateCustomQuoteCard };
