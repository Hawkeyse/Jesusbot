/**
 * Renders sermon notes from the recorded VC transcript onto the Note 2 background.
 */
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const ASSET_DIR = path.join(__dirname, '..', 'assets');
const FONT_DIR = path.join(ASSET_DIR, 'fonts');
const IMAGE_DIR = path.join(ASSET_DIR, 'images');
const BACKGROUND_PATH = path.join(IMAGE_DIR, 'Note 2.png');
const JESUSBOT_LOGO_PATH = path.join(IMAGE_DIR, 'Jesusbot.jpg');
const INK = '#1A1A1A';
const BODY_INK = '#292929';
const TITLE_FONT = 'Sermon Playfair Bold';
const BODY_FONT = 'Sermon EB Garamond';

GlobalFonts.registerFromPath(path.join(FONT_DIR, 'PlayfairDisplay-Bold.ttf'), TITLE_FONT);
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'EBGaramond-Regular.ttf'), BODY_FONT);

let backgroundPromise = null;
let jesusBotLogoPromise = null;

function getBackground() {
  if (!backgroundPromise) backgroundPromise = loadImage(BACKGROUND_PATH);
  return backgroundPromise;
}

function getJesusBotLogo() {
  if (!jesusBotLogoPromise) jesusBotLogoPromise = loadImage(JESUSBOT_LOGO_PATH);
  return jesusBotLogoPromise;
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function fitText(ctx, text, {
  fontFamily,
  maxWidth,
  maxHeight,
  maxFontSize,
  minFontSize,
  lineHeightRatio = 1.35
}) {
  let fontSize = maxFontSize;
  let lines = [];
  let lineHeight = 0;
  while (fontSize >= minFontSize) {
    ctx.font = `${fontSize}px "${fontFamily}"`;
    lines = wrapText(ctx, text, maxWidth);
    lineHeight = Math.round(fontSize * lineHeightRatio);
    if (lines.length * lineHeight <= maxHeight) break;
    if (fontSize === minFontSize) {
      throw new Error(`${fontFamily} text does not fit the sermon card`);
    }
    fontSize = Math.max(minFontSize, fontSize - 2);
  }
  return { lines, lineHeight, fontSize };
}

function drawCenteredLines(ctx, lines, centerX, topY, lineHeight) {
  lines.forEach((line, index) => {
    ctx.fillText(line, centerX, topY + index * lineHeight + lineHeight * 0.78);
  });
}

function drawContainedImage(ctx, image, centerX, centerY, maxSize) {
  const scale = Math.min(maxSize / image.width, maxSize / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  ctx.drawImage(image, centerX - width / 2, centerY - height / 2, width, height);
}

async function loadServerLogo(url) {
  if (!url) throw new Error('Server icon is unavailable for the sermon card');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load server icon: HTTP ${response.status}`);
  return loadImage(Buffer.from(await response.arrayBuffer()));
}

/**
 * @param {{ title: string, summary: string, recommendedBibleVerse: string|null, keyPoints: string[] }} notes
 * @param {{ preacherName: string, serverLogoUrl: string }} footer
 * @param {{ sessionType?: 'sermon'|'radio' }} options
 * @returns {Promise<Buffer>} PNG image buffer
 */
async function generateSermonCard(notes, footer, options = {}) {
  const sessionName = options.sessionType === 'radio' ? 'session' : 'sermon';
  const [background, serverLogo, jesusBotLogo] = await Promise.all([
    getBackground(),
    loadServerLogo(footer.serverLogoUrl),
    getJesusBotLogo()
  ]);
  const W = background.width;
  const H = background.height;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(background, 0, 0, W, H);

  const contentWidth = W * 0.64;
  const contentLeft = (W - contentWidth) / 2;
  const titleLayout = fitText(ctx, notes.title, {
    fontFamily: TITLE_FONT,
    maxWidth: contentWidth,
    maxHeight: H * 0.11,
    maxFontSize: 124,
    minFontSize: 72,
    lineHeightRatio: 1.15
  });
  const titleHeight = titleLayout.lines.length * titleLayout.lineHeight;
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = `${titleLayout.fontSize}px "${TITLE_FONT}"`;
  drawCenteredLines(ctx, titleLayout.lines, W / 2, H * 0.22 + (H * 0.11 - titleHeight) / 2, titleLayout.lineHeight);

  const labelFontSize = 68;
  ctx.font = `${labelFontSize}px "${TITLE_FONT}"`;
  ctx.fillStyle = INK;
  ctx.fillText('Summary', W / 2, H * 0.355);

  const summaryLayout = fitText(ctx, notes.summary, {
    fontFamily: BODY_FONT,
    maxWidth: contentWidth,
    maxHeight: H * 0.125,
    maxFontSize: 98,
    minFontSize: 68,
    lineHeightRatio: 1.35
  });
  ctx.font = `${summaryLayout.fontSize}px "${BODY_FONT}"`;
  ctx.fillStyle = BODY_INK;
  drawCenteredLines(
    ctx,
    summaryLayout.lines,
    W / 2,
    H * 0.37 + (H * 0.125 - summaryLayout.lines.length * summaryLayout.lineHeight) / 2,
    summaryLayout.lineHeight
  );

  ctx.font = `${labelFontSize}px "${TITLE_FONT}"`;
  ctx.fillStyle = INK;
  ctx.fillText('Recommended Bible Verse', W / 2, H * 0.51);
  if (notes.recommendedBibleVerse) {
    ctx.font = `96px "${TITLE_FONT}"`;
    ctx.fillText(notes.recommendedBibleVerse, W / 2, H * 0.555);
  } else {
    ctx.font = `78px "${BODY_FONT}"`;
    ctx.fillStyle = BODY_INK;
    ctx.fillText(`No clear verse recommendation from the ${sessionName}`, W / 2, H * 0.555);
  }

  ctx.font = `${labelFontSize}px "${TITLE_FONT}"`;
  ctx.fillText('Key Points', W / 2, H * 0.60);

  const points = notes.keyPoints.slice(0, 4);
  const pointsTop = H * 0.635;
  const pointsHeight = H * 0.19;
  let pointFontSize = 92;
  let pointLines = [];
  let pointLineHeight = 0;
  let pointGap = 0;
  const numberColumnWidth = 88;
  while (pointFontSize >= 50) {
    ctx.font = `${pointFontSize}px "${BODY_FONT}"`;
    pointLineHeight = Math.round(pointFontSize * 1.3);
    pointGap = Math.round(pointFontSize * 0.35);
    pointLines = points.map(point => wrapText(ctx, point, contentWidth - numberColumnWidth));
    const totalPointHeight = pointLines.reduce((total, lines) => total + lines.length * pointLineHeight, 0)
      + Math.max(0, points.length - 1) * pointGap;
    if (totalPointHeight <= pointsHeight) break;
    if (pointFontSize === 50) throw new Error('Key points do not fit the sermon card');
    pointFontSize -= 2;
  }
  ctx.font = `${pointFontSize}px "${BODY_FONT}"`;
  const pointTextWidth = pointLines.reduce(
    (maxWidth, lines) => Math.max(maxWidth, ...lines.map(line => ctx.measureText(line).width)),
    0
  );
  const pointLeft = (W - numberColumnWidth - pointTextWidth) / 2;
  const pointTextLeft = pointLeft + numberColumnWidth;
  let pointY = pointsTop;
  for (let index = 0; index < pointLines.length; index += 1) {
    const lines = pointLines[index];
    ctx.font = `${pointFontSize}px "${TITLE_FONT}"`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.fillText(`${index + 1}.`, pointLeft, pointY + pointLineHeight * 0.78);

    ctx.font = `${pointFontSize}px "${BODY_FONT}"`;
    ctx.fillStyle = BODY_INK;
    for (const line of lines) {
      ctx.fillText(line, pointTextLeft, pointY + pointLineHeight * 0.78);
      pointY += pointLineHeight;
    }
    if (index < pointLines.length - 1) pointY += pointGap;
  }

  const footerCenterY = H * 0.935;
  const footerLogoSize = H * 0.07;
  const preacherNameX = W * 0.08;
  const footerDividerX = W * 0.72;
  const serverLogoCenterX = W * 0.82;
  const jesusBotLogoCenterX = W * 0.93;
  ctx.font = `100px "${TITLE_FONT}"`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  const preacherName = footer.preacherName || 'Unknown Speaker';
  const preacherMaxWidth = footerDividerX - preacherNameX - W * 0.07;
  while (ctx.measureText(preacherName).width > preacherMaxWidth && parseInt(ctx.font, 10) > 48) {
    ctx.font = `${parseInt(ctx.font, 10) - 4}px "${TITLE_FONT}"`;
  }
  if (ctx.measureText(preacherName).width > preacherMaxWidth) {
    throw new Error('Preacher name does not fit the sermon card footer');
  }
  ctx.fillText(preacherName, preacherNameX, footerCenterY + 28);

  ctx.beginPath();
  ctx.moveTo(footerDividerX, H * 0.90);
  ctx.lineTo(footerDividerX, H * 0.97);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();

  drawContainedImage(ctx, serverLogo, serverLogoCenterX, footerCenterY, footerLogoSize);
  drawContainedImage(ctx, jesusBotLogo, jesusBotLogoCenterX, footerCenterY, footerLogoSize);

  return canvas.toBuffer('image/png');
}

module.exports = { generateSermonCard };
