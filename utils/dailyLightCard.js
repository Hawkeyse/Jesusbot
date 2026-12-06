const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const IMAGE_DIR = path.join(__dirname, '..', 'assets', 'images');
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');

GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Regular.ttf'), 'Inter');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Bold.ttf'), 'Inter Bold');

const COLORS = ['yellow', 'purple', 'teal', 'navy', 'red', 'green', 'brown', 'burgundy'];
const imageCache = new Map();

function wrapText(ctx, text, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(test).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function getBackground(color) {
  if (!imageCache.has(color)) {
    imageCache.set(color, loadImage(path.join(IMAGE_DIR, `${color} quote.png`)));
  }
  return imageCache.get(color);
}

async function generateDailyLightCard(verse, color) {
  const selectedColor = COLORS.includes(color) ? color : COLORS[Math.floor(Math.random() * COLORS.length)];
  const background = await getBackground(selectedColor);
  const canvas = createCanvas(background.width, background.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(background, 0, 0);

  const cleanText = verse.text
    .replace(/^\*\*\d+\*\*\s*/, '')
    .replace(/\*\*(\d+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  const maxWidth = background.width * 0.68;
  const verseZoneHeight = background.height * 0.44;
  let fontSize = 72;
  let lines = [];
  let lineHeight = 100;

  while (fontSize >= 38) {
    ctx.font = `${fontSize}px "Inter"`;
    lines = wrapText(ctx, cleanText, maxWidth);
    lineHeight = Math.round(fontSize * 1.32);
    if (lines.length * lineHeight <= verseZoneHeight) break;
    fontSize -= 2;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#111827';

  let referenceSize = 78;
  ctx.font = `${referenceSize}px "Inter Bold"`;
  while (ctx.measureText(verse.reference.toUpperCase()).width > background.width * 0.72 && referenceSize > 42) {
    referenceSize -= 2;
    ctx.font = `${referenceSize}px "Inter Bold"`;
  }
  ctx.fillText(verse.reference.toUpperCase(), background.width / 2, background.height * 0.36);

  ctx.font = `${fontSize}px "Inter"`;
  const blockHeight = lines.length * lineHeight;
  const startY = background.height * 0.43 + (verseZoneHeight - blockHeight) / 2;
  lines.forEach((line, index) => {
    ctx.fillText(line, background.width / 2, startY + index * lineHeight);
  });

  ctx.font = '38px "Inter Bold"';
  ctx.fillStyle = '#111827';
  ctx.fillText('DAILY LIGHT', background.width / 2, background.height * 0.90);

  return canvas.toBuffer('image/png');
}

module.exports = { COLORS, generateDailyLightCard };
