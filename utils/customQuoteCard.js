const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const IMAGE_DIR = path.join(__dirname, '..', 'assets', 'images');
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');

GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Regular.ttf'), 'Inter');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Bold.ttf'), 'Inter Bold');

const imageCache = new Map();

function wrapText(ctx, text, maxWidth) {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines = [];

  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }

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

async function getBackground(color) {
  if (!imageCache.has(color)) {
    imageCache.set(color, loadImage(path.join(IMAGE_DIR, `${color} quote.png`)));
  }
  return imageCache.get(color);
}

async function generateCustomQuoteCard({ text, displayName, serverName, color }) {
  const background = await getBackground(color);
  const canvas = createCanvas(background.width, background.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(background, 0, 0);

  const textX = background.width * 0.20;
  const maxWidth = background.width * 0.61;
  const maxHeight = background.height * 0.34;
  let fontSize = 145;
  let lines = [];
  let lineHeight = 138;

  const displayText = text.toUpperCase();

  while (fontSize >= 36) {
    ctx.font = `${fontSize}px "Inter Bold"`;
    lines = wrapText(ctx, displayText, maxWidth);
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
    ctx.fillText(line, textX, startY + index * lineHeight);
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

  return canvas.toBuffer('image/png');
}

module.exports = { generateCustomQuoteCard };
