/**
 * Renders a Bible verse onto the Bible 1 background as a shareable image card.
 */
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const IMAGE_DIR = path.join(__dirname, '..', 'assets', 'images');
const BACKGROUND_PATH = path.join(IMAGE_DIR, 'Bible 1.png');

GlobalFonts.registerFromPath(path.join(FONT_DIR, 'PlayfairDisplay-Bold.ttf'), 'Playfair Display Bold');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'EBGaramond-Regular.ttf'), 'EB Garamond');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'EBGaramond-SemiBold.ttf'), 'EB Garamond SemiBold');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Regular.ttf'), 'Inter');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'Inter-Bold.ttf'), 'Inter Bold');

const INK = '#1A1A1A';

let backgroundPromise = null;
function getBackground() {
  if (!backgroundPromise) backgroundPromise = loadImage(BACKGROUND_PATH);
  return backgroundPromise;
}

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

function fitVerseText(ctx, text, { maxWidth, maxHeight, maxFontSize = 60, minFontSize = 26, lineHeightRatio = 1.4 }) {
  let fontSize = maxFontSize;
  let lines = [];
  let lineHeight = 0;
  while (fontSize >= minFontSize) {
    ctx.font = `${fontSize}px "Inter"`;
    lines = wrapText(ctx, text, maxWidth);
    lineHeight = Math.round(fontSize * lineHeightRatio);
    if (lines.length * lineHeight <= maxHeight) break;
    fontSize -= 2;
  }
  return { fontSize, lines, lineHeight };
}

/**
 * @param {{ reference: string, text: string, translation: string }} verse
 * @returns {Promise<Buffer>} PNG image buffer
 */
async function generateVerseCard(verse) {
  const bg = await getBackground();
  const W = bg.width;
  const H = bg.height;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.drawImage(bg, 0, 0, W, H);

  // verse.text carries markdown for the embed format (e.g. "**16** For God...").
  // Drop the redundant leading verse number (the reference is shown below) and
  // de-markdown any remaining inline numbers from multi-verse ranges.
  const cleanText = verse.text
    .replace(/^\*\*\d+\*\*\s*/, '')
    .replace(/\*\*(\d+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const verseText = cleanText;

  const sideMargin = W * 0.09;
  const maxWidth = W - sideMargin * 2;
  const referenceY = H * 0.30;
  const verseZoneTop = H * 0.36;
  const verseZoneHeight = H * 0.42;

  const { fontSize, lines, lineHeight } = fitVerseText(ctx, verseText, {
    maxWidth,
    maxHeight: verseZoneHeight,
    maxFontSize: 74,
    minFontSize: 42,
    lineHeightRatio: 1.35
  });

  const blockHeight = lines.length * lineHeight;
  const blockStartY = verseZoneTop + (verseZoneHeight - blockHeight) / 2;

  // Keep the reference prominent while shrinking unusually long names to fit.
  const reference = verse.reference.toUpperCase();
  let referenceFontSize = 96;
  const referenceMaxWidth = W * 0.82;
  while (referenceFontSize > 42) {
    ctx.font = `${referenceFontSize}px "Inter Bold"`;
    if (ctx.measureText(reference).width <= referenceMaxWidth) break;
    referenceFontSize -= 2;
  }
  ctx.font = `${referenceFontSize}px "Inter Bold"`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.fillText(reference, W / 2, referenceY);

  ctx.font = `${fontSize}px "Inter"`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, blockStartY + i * lineHeight + lineHeight * 0.78);
  });

  return canvas.toBuffer('image/png');
}

module.exports = { generateVerseCard };
