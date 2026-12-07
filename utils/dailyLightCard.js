const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { drawPoweredBy } = require('./poweredByBadge');

const IMAGE_DIR = path.join(__dirname, '..', 'assets', 'images');
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');

GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Regular.ttf'), 'Inter');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Bold.ttf'), 'Inter Bold');

const COLORS = ['yellow', 'purple', 'teal', 'navy', 'red', 'green', 'brown', 'burgundy'];
const imageCache = new Map();

function wrapText(ctx, text, maxWidth) {
  const lines = [];

  const paragraphs = text.split(/\n+/).filter(paragraph => paragraph.trim());
  for (let index = 0; index < paragraphs.length; index += 1) {
    const paragraph = paragraphs[index];
    if (index) lines.push('');
    const words = paragraph.trim().split(/\s+/);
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
  }
  return lines;
}

function getContrastTextColor(ctx, x, y) {
  const [red, green, blue] = ctx.getImageData(x, y, 1, 1).data;
  const linearize = value => {
    const channel = value / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const backgroundLuminance =
    0.2126 * linearize(red) +
    0.7152 * linearize(green) +
    0.0722 * linearize(blue);
  const darkLuminance = 0.2126 * linearize(17) + 0.7152 * linearize(24) + 0.0722 * linearize(39);
  const contrast = foreground =>
    (Math.max(foreground, backgroundLuminance) + 0.05) /
    (Math.min(foreground, backgroundLuminance) + 0.05);

  return contrast(1) > contrast(darkLuminance) ? '#ffffff' : '#111827';
}

async function getBackground(color) {
  if (!imageCache.has(color)) {
    imageCache.set(color, loadImage(path.join(IMAGE_DIR, `${color} quote.png`)));
  }
  return imageCache.get(color);
}

async function generateDailyLightCard(message, color) {
  const selectedColor = COLORS.includes(color) ? color : COLORS[Math.floor(Math.random() * COLORS.length)];
  const background = await getBackground(selectedColor);
  const canvas = createCanvas(background.width, background.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(background, 0, 0);

  const cleanText = message
    .replace(/\r\n/g, '\n')
    .trim();

  const maxWidth = background.width * 0.68;
  const textZoneTop = background.height * 0.30;
  const textZoneHeight = background.height * 0.40;
  let fontSize = 78;
  let lines = [];
  let lineHeight = 100;

  while (fontSize >= 38) {
    ctx.font = `${fontSize}px "Inter Bold"`;
    lines = wrapText(ctx, cleanText, maxWidth);
    lineHeight = Math.round(fontSize * 1.32);
    if (lines.length * lineHeight <= textZoneHeight) break;
    fontSize -= 2;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#111827';
  ctx.font = `${fontSize}px "Inter Bold"`;
  const blockHeight = lines.length * lineHeight;
  const startY = textZoneTop + (textZoneHeight - blockHeight) / 2 + lineHeight * 0.78;
  lines.forEach((line, index) => {
    ctx.fillText(line, background.width / 2, startY + index * lineHeight);
  });

  const labelY = background.height * 0.90;
  ctx.font = '42px "Inter Bold"';
  ctx.fillStyle = getContrastTextColor(ctx, Math.floor(background.width / 2), Math.floor(labelY));
  ctx.fillText('DAILY LIGHT', background.width / 2, labelY);

  await drawPoweredBy(ctx, background.width, background.height);

  return canvas.toBuffer('image/png');
}

module.exports = { COLORS, generateDailyLightCard };
